// engine/whisper.js - Chunk-based transcription with speaker detection
const EventEmitter = require("events");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

class WhisperEngine extends EventEmitter {
    constructor() {
        super();
        this.fullTranscript = "";
        this.isRecording = false;
        this.audioBuffer = [];
        this.chunkBuffer = [];
        this.overlapBuffer = [];
        this.previousChunkText = "";
        this.speakerSegments = [];
        this.currentSpeaker = null;
        this.speakerCount = 0;
        this.previousAudioSignature = null;
        this.chunkStartTime = 0;
        this.isProcessing = false;

        // Constants - 2s chunks balance latency vs. Whisper accuracy
        this.CHUNK_DURATION = 2000;
        this.OVERLAP_DURATION = 300;
        this.SAMPLE_RATE = 16000;
        this.CHANNELS = 1;
        this.BITS_PER_SAMPLE = 16;

        // Temp directory for audio chunks
        this.tempAudioDir = path.join(os.tmpdir(), 'whisper-audio-v5');
        if (!fs.existsSync(this.tempAudioDir)) {
            fs.mkdirSync(this.tempAudioDir, { recursive: true });
        }
    }

    // Helper: Create WAV header
    createWavHeader(dataLength) {
        const buffer = Buffer.alloc(44);
        buffer.write('RIFF', 0);
        buffer.writeUInt32LE(36 + dataLength, 4);
        buffer.write('WAVE', 8);
        buffer.write('fmt ', 12);
        buffer.writeUInt32LE(16, 16);
        buffer.writeUInt16LE(1, 20); // PCM
        buffer.writeUInt16LE(this.CHANNELS, 22);
        buffer.writeUInt32LE(this.SAMPLE_RATE, 24);
        buffer.writeUInt32LE(this.SAMPLE_RATE * this.CHANNELS * this.BITS_PER_SAMPLE / 8, 28);
        buffer.writeUInt16LE(this.CHANNELS * this.BITS_PER_SAMPLE / 8, 32);
        buffer.writeUInt16LE(this.BITS_PER_SAMPLE, 34);
        buffer.write('data', 36);
        buffer.writeUInt32LE(dataLength, 40);
        return buffer;
    }

    // Helper: Analyze audio for speaker detection
    analyzeAudioForSpeaker(audioBuffer) {
        const samples = new Int16Array(audioBuffer.buffer, audioBuffer.byteOffset, audioBuffer.length / 2);

        let sumSquares = 0;
        for (let i = 0; i < samples.length; i++) {
            sumSquares += samples[i] * samples[i];
        }
        const rms = Math.sqrt(sumSquares / samples.length);

        let zeroCrossings = 0;
        for (let i = 1; i < samples.length; i++) {
            if ((samples[i] >= 0 && samples[i - 1] < 0) || (samples[i] < 0 && samples[i - 1] >= 0)) {
                zeroCrossings++;
            }
        }
        const zcr = zeroCrossings / samples.length;

        return {
            energy: rms,
            zeroCrossingRate: zcr,
            spectralCentroid: rms * zcr
        };
    }

    // Helper: Detect speaker change
    detectSpeakerChange(currentSignature, previousSignature) {
        if (!previousSignature) return false;

        const energyDiff = Math.abs(currentSignature.energy - previousSignature.energy) /
            Math.max(currentSignature.energy, previousSignature.energy, 1);
        const zcrDiff = Math.abs(currentSignature.zeroCrossingRate - previousSignature.zeroCrossingRate) /
            Math.max(currentSignature.zeroCrossingRate, previousSignature.zeroCrossingRate, 0.01);

        const ENERGY_THRESHOLD = 0.4;
        const ZCR_THRESHOLD = 0.3;

        return (energyDiff > ENERGY_THRESHOLD || zcrDiff > ZCR_THRESHOLD);
    }

    // Helper: Transcribe chunk with configured provider
    async transcribeChunk(audioPath, modelPath, contextPrompt = "") {
        const configManager = require("./configManager");
        const provider = configManager.getProvider('whisper');

        try {
            if (provider === 'openai') {
                const openAIWhisper = require("./ai/openAIWhisperClient");
                const transcription = await openAIWhisper.transcribeChunk(audioPath, contextPrompt);
                return transcription;
            } else {
                return await this.transcribeChunkLocal(audioPath, modelPath, contextPrompt);
            }
        } catch (error) {
            console.error('Transcription error:', error);
            throw error;
        }
    }

    // Helper: Transcribe chunk with local whisper.cpp
    async transcribeChunkLocal(audioPath, modelPath, contextPrompt = "") {
        return new Promise((resolve, reject) => {
            const args = [
                '-m', modelPath,
                '-f', audioPath,
                '-t', '4',
                '-l', 'en',
                '--no-timestamps',
                '-bs', '5',
                '-bo', '5',
                '-mc', '-1',
                '--entropy-thold', '2.4',
                '--logprob-thold', '-1.0',
            ];

            if (contextPrompt && contextPrompt.length > 0) {
                args.push('--prompt', contextPrompt);
            }

            const whisperBinary = path.join(__dirname, "../whisper/main.exe");
            const { spawn } = require("child_process");
            const whisper = spawn(whisperBinary, args);

            let stdout = '';
            let stderr = '';

            whisper.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            whisper.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            whisper.on('close', (code) => {
                if (code !== 0) {
                    console.error('Whisper exited with code', code, stderr || stdout);
                    reject(new Error(`Whisper exited with code ${code}: ${stderr || 'No error message'}`));
                } else {
                    const lines = stdout.split('\n');
                    const transcription = lines
                        .filter(line => !line.includes('[') && line.trim().length > 0)
                        .join(' ')
                        .trim();
                    resolve(transcription);
                }
            });

            whisper.on('error', (error) => {
                reject(error);
            });
        });
    }

    // Known Whisper hallucination phrases emitted on silence/noise
    static HALLUCINATIONS = [
        /^thank you\.?$/i,
        /^thanks\.?$/i,
        /^thank you so much\.?$/i,
        /^thanks for watching\.?$/i,
        /^thank you for watching\.?$/i,
        /^like and subscribe\.?$/i,
        /^subscribe\.?$/i,
        /^please subscribe\.?$/i,
        /^bye\.?$/i,
        /^bye bye\.?$/i,
        /^you\.?$/i,
        /^\.$/,
        /^…$/,
        /^\.{2,}$/,
        /www\.\S+\.\S+/i,           // URLs
        /\.co\.uk/i,
        /subtitles?\s+by/i,
        /transcribed?\s+by/i,
        /closed\s+captions?/i,
        // Foreign language detection — non-Latin or extended Latin characters
        // (Romanian, Mandarin, Arabic, etc.) indicate a hallucination
        /[^\u0000-\u024F\s]/,        // anything outside Basic Latin + Latin Extended
        /[\u0100-\u024F]{3,}/,       // 3+ consecutive extended Latin chars (ș, ț, ă etc.)
    ];

    filterHallucinations(text) {
        if (!text) return '';
        const t = text.trim();
        for (const pattern of WhisperEngine.HALLUCINATIONS) {
            if (pattern.test(t)) return '';
        }
        return t;
    }

    // RMS energy check — returns true if the chunk is loud enough to contain speech
    isSpeechPresent(pcmData) {
        const samples = new Int16Array(pcmData.buffer, pcmData.byteOffset, pcmData.length / 2);
        let sum = 0;
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
        const rms = Math.sqrt(sum / samples.length);
        return rms > 10;
    }

    // Process accumulated audio chunk
    async processAudioChunk() {
        if (this.isProcessing || !this.isRecording) return;
        this.isProcessing = true;

        try {
            const pcmData = Buffer.concat(this.chunkBuffer);

            if (!this.isSpeechPresent(pcmData)) {
                this.isProcessing = false;
                return;
            }

            const wavHeader = this.createWavHeader(pcmData.length);
            const wavData = Buffer.concat([wavHeader, pcmData]);

            const timestamp = Date.now();
            const tempWavPath = path.join(this.tempAudioDir, `chunk_${timestamp}.wav`);

            fs.writeFileSync(tempWavPath, wavData);

            // Speaker detection
            const audioSignature = this.analyzeAudioForSpeaker(pcmData);
            const speakerChanged = this.detectSpeakerChange(audioSignature, this.previousAudioSignature);

            if (speakerChanged) {
                this.speakerCount++;
                this.currentSpeaker = `Speaker ${this.speakerCount}`;
            } else if (!this.currentSpeaker) {
                this.speakerCount = 1;
                this.currentSpeaker = 'Speaker 1';
            }

            this.previousAudioSignature = audioSignature;

            const configManager = require("./configManager");
            const provider = configManager.getProvider('whisper');

            let modelPath = null;
            if (provider === 'ollama') {
                const modelManager = require("./modelManager");
                modelPath = modelManager.getActiveModelPath();

                if (!modelPath || !fs.existsSync(modelPath)) {
                    console.error('Whisper model not found');
                    fs.unlinkSync(tempWavPath);
                    this.isProcessing = false;
                    return;
                }
            }

            const contextPrompt = this.previousChunkText.split(' ').slice(-150).join(' ');
            const rawText = await this.transcribeChunk(tempWavPath, modelPath, contextPrompt);
            const text = this.filterHallucinations(rawText);

            if (text && text.trim().length > 0) {
                const trimmedText = text.trim();

                // Smart merging: remove overlap
                let mergedText = trimmedText;
                if (this.previousChunkText.length > 0) {
                    const prevWords = this.previousChunkText.split(' ');
                    const newWords = trimmedText.split(' ');
                    const lastFewWords = prevWords.slice(-5);

                    let overlapIndex = -1;
                    for (let i = 0; i < Math.min(5, newWords.length); i++) {
                        const checkWords = newWords.slice(0, i + 1).join(' ').toLowerCase();
                        const endWords = lastFewWords.slice(-(i + 1)).join(' ').toLowerCase();

                        if (checkWords === endWords) {
                            overlapIndex = i;
                        }
                    }

                    if (overlapIndex >= 0) {
                        mergedText = newWords.slice(overlapIndex + 1).join(' ');
                    }
                }

                const segment = {
                    speaker: this.currentSpeaker,
                    text: mergedText,
                    timestamp: timestamp,
                    speakerChanged: speakerChanged
                };

                this.speakerSegments.push(segment);

                if (this.fullTranscript.length > 0 && mergedText.length > 0) {
                    this.fullTranscript += ' ' + mergedText;
                } else {
                    this.fullTranscript = mergedText;
                }

                this.previousChunkText = trimmedText;

                this.emit("segment", segment);
                this.emit("update", {
                    text: mergedText,
                    fullText: this.fullTranscript.trim(),
                    speaker: this.currentSpeaker,
                    speakerChanged: speakerChanged
                });
            }

            fs.unlinkSync(tempWavPath);
        } catch (error) {
            console.error('Chunk processing error:', error);
        } finally {
            this.isProcessing = false;
        }
    }

    // Handle incoming audio data
    onAudioData(data) {
        if (!this.isRecording) return;

        // Realtime provider: send all audio, API handles its own noise suppression
        if (this.realtimeClient) {
            this.realtimeClient.sendAudio(data);
            return;
        }

        this.chunkBuffer.push(data);
        this.audioBuffer.push(data);

        // Maintain overlap buffer
        const overlapBytes = (this.SAMPLE_RATE * 2 * this.OVERLAP_DURATION) / 1000;
        const currentBufferSize = this.chunkBuffer.reduce((sum, buf) => sum + buf.length, 0);

        if (currentBufferSize > overlapBytes) {
            const combinedBuffer = Buffer.concat(this.chunkBuffer);
            this.overlapBuffer = [combinedBuffer.slice(-overlapBytes)];
        }

        const elapsed = Date.now() - this.chunkStartTime;

        if (elapsed >= this.CHUNK_DURATION && !this.isProcessing) {
            this.processAudioChunk().then(() => {
                this.chunkBuffer = this.overlapBuffer.length > 0 ? [...this.overlapBuffer] : [];
                this.chunkStartTime = Date.now();
            });
        }
    }

    // Start recording
    async startRecording() {
        if (this.isRecording) return;

        this.isRecording = true;
        this.fullTranscript = "";
        this.audioBuffer = [];
        this.chunkBuffer = [];
        this.overlapBuffer = [];
        this.previousChunkText = "";
        this.speakerSegments = [];
        this.currentSpeaker = null;
        this.speakerCount = 0;
        this.previousAudioSignature = null;
        this.chunkStartTime = Date.now();
        this.isProcessing = false;
        this.realtimeClient = null;

        const configManager = require("./configManager");
        const provider = configManager.getProvider('whisper');

        if (provider === 'openai-realtime') {
            const OpenAIRealtimeClient = require("./ai/openAIRealtimeClient");
            this.realtimeClient = new OpenAIRealtimeClient();

            this.realtimeClient.on('transcription', (text) => {
                const filtered = this.filterHallucinations(text.trim());
                if (!filtered) return;
                if (this.fullTranscript.length > 0 && !this.fullTranscript.endsWith(' ')) {
                    this.fullTranscript += ' ';
                }
                this.fullTranscript += filtered;
                this.emit('update', {
                    text: filtered,
                    fullText: this.fullTranscript.trim(),
                    speaker: 'Speaker 1',
                    speakerChanged: false
                });
            });

            this.realtimeClient.on('error', (err) => {
                console.error('Realtime client error:', err.message);
            });

            try {
                await this.realtimeClient.connect();
            } catch (err) {
                this.realtimeClient.disconnect();
                this.realtimeClient = null;
                this.isRecording = false;
                throw err;
            }
        }

        const audio = require("./audio");
        audio.startAudio((pcmData) => {
            this.onAudioData(pcmData);
        });
    }

    // Stop recording
    async stopRecording() {
        if (!this.isRecording) return;

        this.isRecording = false;

        const audio = require("./audio");
        audio.stopAudio();

        if (this.realtimeClient) {
            this.realtimeClient.disconnect();
            this.realtimeClient = null;
        } else {
            // Process remaining chunk buffer (batch providers only)
            await new Promise(resolve => setTimeout(resolve, 100));

            if (this.chunkBuffer.length > 0) {
                const pcmData = Buffer.concat(this.chunkBuffer);
                const audioSeconds = (pcmData.length / this.SAMPLE_RATE / 2).toFixed(2);

                if (parseFloat(audioSeconds) > 2.0) {
                    const wavHeader = this.createWavHeader(pcmData.length);
                    const wavData = Buffer.concat([wavHeader, pcmData]);
                    const finalAudioPath = path.join(this.tempAudioDir, 'final_audio.wav');

                    fs.writeFileSync(finalAudioPath, wavData);

                    try {
                        const configManager = require("./configManager");
                        const provider = configManager.getProvider('whisper');

                        let modelPath = null;
                        if (provider === 'ollama') {
                            const modelManager = require("./modelManager");
                            modelPath = modelManager.getActiveModelPath();
                        }

                        const contextPrompt = this.previousChunkText.split(' ').slice(-150).join(' ');
                        const text = await this.transcribeChunk(finalAudioPath, modelPath, contextPrompt);

                        if (text && text.trim().length > 0) {
                            this.fullTranscript = this.fullTranscript.length > 0
                                ? this.fullTranscript + ' ' + text.trim()
                                : text.trim();
                        }

                        fs.unlinkSync(finalAudioPath);
                    } catch (error) {
                        console.error('Final transcription error:', error);
                        if (fs.existsSync(finalAudioPath)) fs.unlinkSync(finalAudioPath);
                    }
                }
            }
        }

        this.emit("final", {
            text: this.fullTranscript.trim(),
            segments: this.speakerSegments,
            speakerCount: this.speakerCount
        });
    }

    // Get transcript (v4 format)
    getTranscript() {
        return {
            transcript: this.fullTranscript.trim(),
            segments: this.speakerSegments
        };
    }

    // Get segments
    getSegments() {
        return this.speakerSegments;
    }
}

const whisperEngine = new WhisperEngine();
module.exports = whisperEngine;
