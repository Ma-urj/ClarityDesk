require('dotenv').config();
const EventEmitter = require('events');
const WebSocket = require('ws');

const RECONNECT_DELAY_MS = 1500;
const MAX_RECONNECT_ATTEMPTS = 10;
const HEARTBEAT_INTERVAL_MS = 20000; // ping every 20s
const HEARTBEAT_TIMEOUT_MS = 8000;   // reconnect if no pong within 8s
// Reconnect this many ms before session expires to avoid mid-sentence cuts
const PREEMPTIVE_RECONNECT_MS = 30000;
// If audio is flowing but no transcription arrives for this long, force reconnect
const TRANSCRIPTION_TIMEOUT_MS = 45000;

// Upsample 16kHz mono Int16 PCM to 24kHz (Realtime API requirement)
function resample16to24(buffer) {
    const inputSamples = Math.floor(buffer.length / 2);
    const outputSamples = Math.floor(inputSamples * 1.5);
    const out = Buffer.alloc(outputSamples * 2);
    let outIdx = 0;
    for (let i = 0; i < inputSamples - 1; i++) {
        const s0 = buffer.readInt16LE(i * 2);
        const s1 = buffer.readInt16LE((i + 1) * 2);
        if (i % 2 === 0) {
            out.writeInt16LE(s0, outIdx++ * 2);
            out.writeInt16LE(Math.round(s0 + (s1 - s0) / 3), outIdx++ * 2);
            out.writeInt16LE(Math.round(s0 + (s1 - s0) * 2 / 3), outIdx++ * 2);
        }
    }
    return out.slice(0, outIdx * 2);
}

class OpenAIRealtimeClient extends EventEmitter {
    constructor() {
        super();
        this.ws = null;
        this.isConnected = false;
        this.intentionalClose = false;
        this.reconnectAttempts = 0;
        this.reconnectTimer = null;
        this.promptContext = '';
        this.forcedCommitInterval = null;
        this.audioBytesSinceCommit = 0;
        this.heartbeatInterval = null;
        this.heartbeatTimeout = null;
        this.sessionExpiryTimer = null;
        this.lastAudioSentAt = 0;
        this.lastTranscriptionAt = 0;
    }

    connect() {
        return new Promise((resolve, reject) => {
            this.intentionalClose = false;
            this._connectInternal(resolve, reject);
        });
    }

    _connectInternal(resolveInitial, rejectInitial) {
        const apiKey = process.env.OPENAI_API_KEY;
        if (!apiKey) {
            const err = new Error('OPENAI_API_KEY is required');
            if (rejectInitial) rejectInitial(err);
            return;
        }

        if (this.ws) {
            this.ws.removeAllListeners();
            if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
                this.ws.close();
            }
            this.ws = null;
        }

        const url = 'wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview';
        const ws = new WebSocket(url, {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'OpenAI-Beta': 'realtime=v1'
            }
        });
        this.ws = ws;

        ws.once('open', () => {
            if (this.ws !== ws) return;
            this.isConnected = true;
            this.reconnectAttempts = 0;
            this.lastAudioSentAt = 0;
            this.lastTranscriptionAt = 0;
            this._sendSessionUpdate();
            this._startForcedCommit();
            this._startHeartbeat(ws);
            if (resolveInitial) { resolveInitial(); resolveInitial = null; }
        });

        ws.on('message', (data) => {
            if (this.ws !== ws) return;
            try { this._handleEvent(JSON.parse(data.toString())); }
            catch (e) { console.error('Realtime parse error:', e); }
        });

        ws.on('error', (err) => {
            console.error('Realtime WebSocket error:', err.message);
            if (rejectInitial) { rejectInitial(err); rejectInitial = null; }
        });

        ws.once('close', (code) => {
            if (this.ws !== ws) return;
            this._stopHeartbeat();
            this._stopForcedCommit();
            this._stopSessionExpiryTimer();
            this.isConnected = false;

            if (this.intentionalClose) return;

            if (this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
                const delay = RECONNECT_DELAY_MS * Math.pow(1.5, this.reconnectAttempts);
                this.reconnectAttempts++;
                this.reconnectTimer = setTimeout(() => {
                    this._connectInternal(null, null);
                }, delay);
            } else {
                console.error('Realtime: max reconnect attempts reached — transcription stopped');
                this.emit('close');
            }
        });

        ws.on('pong', () => {
            if (this.heartbeatTimeout) {
                clearTimeout(this.heartbeatTimeout);
                this.heartbeatTimeout = null;
            }
        });
    }

    _startHeartbeat(ws) {
        this._stopHeartbeat();
        this.heartbeatInterval = setInterval(() => {
            if (!ws || ws.readyState !== WebSocket.OPEN) return;

            if (this.heartbeatTimeout) {
                ws.terminate();
                return;
            }

            // Transcription timeout watchdog: audio flowing but server silently stopped transcribing
            const now = Date.now();
            const audioIsFlowing = this.lastAudioSentAt > 0 && (now - this.lastAudioSentAt) < 5000;
            const transcriptionStalled = this.lastTranscriptionAt > 0 &&
                (now - this.lastTranscriptionAt) > TRANSCRIPTION_TIMEOUT_MS;
            const neverTranscribed = this.lastTranscriptionAt === 0 &&
                this.lastAudioSentAt > 0 && (now - this.lastAudioSentAt) > TRANSCRIPTION_TIMEOUT_MS;

            if (audioIsFlowing && (transcriptionStalled || neverTranscribed)) {
                ws.terminate();
                return;
            }

            ws.ping();
            this.heartbeatTimeout = setTimeout(() => {
                ws.terminate();
            }, HEARTBEAT_TIMEOUT_MS);
        }, HEARTBEAT_INTERVAL_MS);
    }

    _stopHeartbeat() {
        if (this.heartbeatInterval) { clearInterval(this.heartbeatInterval); this.heartbeatInterval = null; }
        if (this.heartbeatTimeout) { clearTimeout(this.heartbeatTimeout); this.heartbeatTimeout = null; }
    }

    _scheduleSessionExpiry(expiresAt) {
        this._stopSessionExpiryTimer();
        const msUntilExpiry = expiresAt * 1000 - Date.now();
        const msUntilReconnect = msUntilExpiry - PREEMPTIVE_RECONNECT_MS;
        if (msUntilReconnect <= 0) return;
        this.sessionExpiryTimer = setTimeout(() => {
            if (this.intentionalClose) return;
            this._connectInternal(null, null);
        }, msUntilReconnect);
    }

    _stopSessionExpiryTimer() {
        if (this.sessionExpiryTimer) { clearTimeout(this.sessionExpiryTimer); this.sessionExpiryTimer = null; }
    }

    _sendSessionUpdate() {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.ws.send(JSON.stringify({
            type: 'session.update',
            session: {
                modalities: ['text'],
                input_audio_format: 'pcm16',
                input_audio_transcription: {
                    model: 'whisper-1',
                    language: 'en',
                    prompt: this.promptContext || ''
                },
                turn_detection: {
                    type: 'server_vad',
                    threshold: 0.4,
                    prefix_padding_ms: 200,
                    silence_duration_ms: 800
                }
            }
        }));
    }

    _startForcedCommit() {
        this._stopForcedCommit();
        this.forcedCommitInterval = setTimeout(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN && this.audioBytesSinceCommit >= 4800) {
                this.ws.send(JSON.stringify({ type: 'input_audio_buffer.commit' }));
                this.audioBytesSinceCommit = 0;
            }
            // Reschedule — behaves like setInterval but restarts on natural pauses
            this._startForcedCommit();
        }, 10000);
    }

    _stopForcedCommit() {
        if (this.forcedCommitInterval) { clearTimeout(this.forcedCommitInterval); this.forcedCommitInterval = null; }
    }

    _handleEvent(event) {
        switch (event.type) {
            case 'session.created':
            case 'session.updated':
                if (event.session?.expires_at) {
                    this._scheduleSessionExpiry(event.session.expires_at);
                }
                break;

            case 'conversation.item.input_audio_transcription.completed':
                if (event.transcript) {
                    this.audioBytesSinceCommit = 0;
                    this.lastTranscriptionAt = Date.now();
                    this._startForcedCommit(); // reset 10s timer — natural pause just occurred
                    const sentences = event.transcript.trim().split(/(?<=[.!?])\s+/);
                    this.promptContext = sentences[sentences.length - 1] || '';
                    this._sendSessionUpdate();
                    this.emit('transcription', event.transcript);
                }
                break;

            case 'conversation.item.input_audio_transcription.failed':
                console.error('Realtime transcription failed:', event.item_id, event.error?.message);
                break;

            case 'error':
                console.error('Realtime API error:', event.error?.code, event.error?.message);
                if (event.error?.code === 'session_expired' || event.error?.code === 'server_error') {
                    if (!this.intentionalClose && this.ws) this.ws.terminate();
                }
                break;
        }
    }

    sendAudio(pcm16kBuffer) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const pcm24k = resample16to24(pcm16kBuffer);
        this.ws.send(JSON.stringify({
            type: 'input_audio_buffer.append',
            audio: pcm24k.toString('base64')
        }));
        this.audioBytesSinceCommit += pcm24k.length;
        this.lastAudioSentAt = Date.now();
    }

    disconnect() {
        this.intentionalClose = true;
        if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
        this._stopHeartbeat();
        this._stopForcedCommit();
        this._stopSessionExpiryTimer();
        if (this.ws) {
            this.ws.removeAllListeners();
            this.ws.close();
            this.ws = null;
        }
        this.isConnected = false;
        this.promptContext = '';
        this.audioBytesSinceCommit = 0;
        this.reconnectAttempts = 0;
    }
}

module.exports = OpenAIRealtimeClient;
