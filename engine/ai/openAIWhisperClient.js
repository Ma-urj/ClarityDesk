require('dotenv').config();
const OpenAI = require('openai');
const fs = require('fs');

// Polyfill File for Node < 20
if (typeof globalThis.File === 'undefined') {
    const { Blob } = require('node:buffer');
    globalThis.File = class File extends Blob {
        constructor(parts, name, options) {
            super(parts, options);
            this.name = name;
            this.lastModified = options?.lastModified ?? Date.now();
        }
    };
}

class OpenAIWhisperClient {
    constructor() {
        this.apiKey = process.env.OPENAI_API_KEY;

        if (!this.apiKey) {
            console.error('OPENAI_API_KEY not found in environment variables');
            throw new Error('OPENAI_API_KEY is required');
        }

        this.client = new OpenAI({
            apiKey: this.apiKey
        });
    }

    //--------------------------------------------------------
    // Transcribe audio chunk with OpenAI Whisper API
    //--------------------------------------------------------
    async transcribeChunk(audioPath, contextPrompt = "") {
        try {
            console.log('🎤 Transcribing with OpenAI Whisper API...');

            const transcription = await this.client.audio.transcriptions.create({
                file: fs.createReadStream(audioPath),
                model: 'whisper-1',
                language: 'en',
                prompt: contextPrompt || '',
                response_format: 'text',
                temperature: 0
            });

            return transcription;
        } catch (error) {
            console.error('💥 OPENAI WHISPER ERROR:', error.message);
            throw error;
        }
    }
}

module.exports = new OpenAIWhisperClient();
