// engine/audio.js
const portAudio = require("naudiodon");

let audioStreams = [];
let onChunkCallback = null;

// WhisperEngine expects 16kHz mono 16-bit PCM.
const TARGET_SAMPLE_RATE = 16000;

// Per-stream sample accumulators for mixing.
// Key: stream index, Value: Int16 sample array
const streamAccumulators = new Map();
// Track last time each stream produced data (for watchdog)
const streamLastData = new Map();
// Keep device config per streamId so watchdog can restart dead streams
const streamDevices = new Map();
let mixInterval = null;
const MIX_INTERVAL_MS = 40; // flush mixed audio every 40ms (~640 samples at 16kHz)
const STREAM_DEAD_THRESHOLD_MS = 12000; // restart stream if silent for 12s

function createPcmResampler({ inputRate, outputRate }) {
    if (inputRate === outputRate) {
        return { push: (chunk) => chunk };
    }

    let carry = Buffer.alloc(0);
    let position = 0;
    const step = inputRate / outputRate;

    const push = (chunk) => {
        if (!chunk || chunk.length < 2) return Buffer.alloc(0);

        let data = chunk;
        if (carry.length > 0) {
            data = Buffer.concat([carry, chunk]);
            carry = Buffer.alloc(0);
        }

        if (data.length % 2 !== 0) {
            carry = data.slice(data.length - 1);
            data = data.slice(0, data.length - 1);
        }

        if (data.length < 4) {
            carry = Buffer.concat([carry, data]);
            return Buffer.alloc(0);
        }

        const input = new Int16Array(data.buffer, data.byteOffset, data.length / 2);
        const out = [];

        while (position + 1 < input.length) {
            const i0 = Math.floor(position);
            const frac = position - i0;
            const s0 = input[i0];
            const s1 = input[i0 + 1];
            let sample = s0 + (s1 - s0) * frac;
            sample = Math.max(-32768, Math.min(32767, Math.round(sample)));
            out.push(sample);
            position += step;
        }

        const keepFrom = Math.max(0, Math.floor(position) - 1);
        if (keepFrom > 0) {
            const remainingSamples = input.length - keepFrom;
            carry = Buffer.alloc(remainingSamples * 2);
            for (let i = 0; i < remainingSamples; i++) {
                carry.writeInt16LE(input[keepFrom + i], i * 2);
            }
            position -= keepFrom;
        } else if (input.length > 0) {
            carry = data;
        }

        if (out.length === 0) return Buffer.alloc(0);
        const outBuf = Buffer.alloc(out.length * 2);
        for (let i = 0; i < out.length; i++) outBuf.writeInt16LE(out[i], i * 2);
        return outBuf;
    };

    return { push };
}

// Average interleaved stereo Int16 PCM down to mono.
function stereoToMono(buffer) {
    const stereoSamples = Math.floor(buffer.length / 4);
    const mono = Buffer.alloc(stereoSamples * 2);
    for (let i = 0; i < stereoSamples; i++) {
        const left = buffer.readInt16LE(i * 4);
        const right = buffer.readInt16LE(i * 4 + 2);
        mono.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round((left + right) / 2))), i * 2);
    }
    return mono;
}

// Mix all stream accumulators by averaging samples, emit the result.
// Streams naturally drift slightly so we use the shortest common length and leave the rest.
function flushMix() {
    if (!onChunkCallback || streamAccumulators.size === 0) return;

    // Watchdog: restart any stream that hasn't produced data recently
    const now = Date.now();
    for (const [streamId, lastData] of streamLastData) {
        if (now - lastData > STREAM_DEAD_THRESHOLD_MS) {
            restartDeadStream(streamId);
            return; // restartDeadStream re-opens all streams, accumulators are reset
        }
    }

    const keys = [...streamAccumulators.keys()];

    if (keys.length === 1) {
        // Single stream — pass through directly
        const samples = streamAccumulators.get(keys[0]);
        if (samples.length === 0) return;
        const out = Buffer.alloc(samples.length * 2);
        for (let i = 0; i < samples.length; i++) out.writeInt16LE(samples[i], i * 2);
        streamAccumulators.set(keys[0], []);
        onChunkCallback(out);
        return;
    }

    // Multi-stream: mix shortest common length
    const minLen = Math.min(...keys.map(k => streamAccumulators.get(k).length));
    if (minLen === 0) return;

    const count = keys.length;
    const out = Buffer.alloc(minLen * 2);
    for (let i = 0; i < minLen; i++) {
        let sum = 0;
        for (const k of keys) sum += streamAccumulators.get(k)[i];
        const mixed = Math.max(-32768, Math.min(32767, Math.round(sum / count)));
        out.writeInt16LE(mixed, i * 2);
    }

    // Keep leftover samples that weren't mixed yet
    for (const k of keys) {
        streamAccumulators.set(k, streamAccumulators.get(k).slice(minLen));
    }

    onChunkCallback(out);
}

function openStream(streamId, device) {
    const channelCount = Math.min(device.maxInputChannels, 2);
    const inputSampleRate = Number(device.defaultSampleRate) || 48000;
    const resampler = createPcmResampler({ inputRate: inputSampleRate, outputRate: TARGET_SAMPLE_RATE });

    streamAccumulators.set(streamId, []);
    streamLastData.set(streamId, Date.now());
    streamDevices.set(streamId, device);

    const stream = new portAudio.AudioIO({
        inOptions: {
            channelCount,
            sampleFormat: portAudio.SampleFormat16Bit,
            sampleRate: inputSampleRate,
            deviceId: device.id,
            closeOnError: false
        }
    });

    stream.on("data", (chunk) => {
        streamLastData.set(streamId, Date.now());
        const mono = channelCount === 2 ? stereoToMono(chunk) : chunk;
        const pcm16k = resampler.push(mono);
        if (pcm16k.length === 0) return;
        const acc = streamAccumulators.get(streamId);
        if (!acc) return;
        const samples = new Int16Array(pcm16k.buffer, pcm16k.byteOffset, pcm16k.length / 2);
        for (let i = 0; i < samples.length; i++) acc.push(samples[i]);
    });

    stream.on("error", (err) => {
        console.error(`Audio stream error (${device.name}):`, err.message);
    });

    stream.start();
    audioStreams.push(stream);
}

function restartDeadStream(streamId) {
    const device = streamDevices.get(streamId);
    if (!device) return;

    // Stop all streams and re-open all known devices (simplest safe approach)
    const allDevices = new Map(streamDevices);
    for (const stream of audioStreams) {
        try {
            stream.removeAllListeners("data");
            stream.removeAllListeners("error");
            if (typeof stream.quit === "function") stream.quit();
        } catch (e) { /* ignore */ }
    }
    audioStreams = [];
    streamAccumulators.clear();
    streamLastData.clear();
    streamDevices.clear();

    for (const [sid, dev] of allDevices) {
        try {
            openStream(sid, dev);
        } catch (e) {
            console.error(`Failed to restart audio stream "${sid}" (${dev.name}):`, e.message);
        }
    }
}

function startAudio(callback) {
    onChunkCallback = callback;

    const devices = portAudio.getDevices();
    const inputs = devices.filter(d => d.maxInputChannels > 0);

    // Find Stereo Mix (system/laptop audio)
    const stereoMix = inputs.find(d => {
        const name = d.name.toLowerCase();
        return (name.includes('stereo mix') || name.includes('what u hear') || name.includes('wave out mix')) &&
               d.hostAPIName === 'Windows WDM-KS';
    });

    // Find microphone — prefer WASAPI, avoid Sound Mapper and loopback devices
    const mic = inputs.find(d => {
        const name = d.name.toLowerCase();
        return d.hostAPIName === 'Windows WASAPI' &&
               !name.includes('stereo mix') && !name.includes('what u hear') &&
               !name.includes('wave out mix') && !name.includes('loopback');
    }) || inputs.find(d => {
        const name = d.name.toLowerCase();
        return d.hostAPIName !== 'Windows DirectSound' &&
               !name.includes('sound mapper') &&
               !name.includes('stereo mix') && !name.includes('what u hear') &&
               !name.includes('wave out mix') && !name.includes('loopback');
    });

    if (!stereoMix && !mic) throw new Error('No input device found');

    if (stereoMix) openStream('stereoMix', stereoMix);
    if (mic) openStream('mic', mic);

    mixInterval = setInterval(flushMix, MIX_INTERVAL_MS);
}

function stopAudio() {
    if (mixInterval) {
        clearInterval(mixInterval);
        mixInterval = null;
    }
    flushMix(); // drain any remaining samples

    for (const stream of audioStreams) {
        try {
            stream.removeAllListeners("data");
            stream.removeAllListeners("error");
            if (typeof stream.quit === "function") stream.quit();
        } catch (e) {
            console.error("Audio stop error:", e);
        }
    }

    audioStreams = [];
    streamAccumulators.clear();
    streamLastData.clear();
    streamDevices.clear();
    onChunkCallback = null;
}

module.exports = { startAudio, stopAudio };
