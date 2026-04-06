require('dotenv').config();
const OpenAI = require('openai');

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

class OpenAIClient {
    constructor() {
        this.apiKey = process.env.OPENAI_API_KEY;

        if (!this.apiKey) {
            console.error('OPENAI_API_KEY not found in environment variables');
            throw new Error('OPENAI_API_KEY is required');
        }

        this.client = new OpenAI({
            apiKey: this.apiKey
        });

        this.activeRequests = new Map();
        this.requestIdCounter = 0;
    }

    //--------------------------------------------------------
    // Chat Completion with streaming support
    //--------------------------------------------------------
    async chatCompletion(messages, onToken = null, requestId = null) {
        const id = requestId || `openai_chat_${this.requestIdCounter++}`;

        console.log(`\n========= OPENAI CHAT REQUEST START [${id}] =========`);
        console.log("Messages count:", messages.length);
        console.log("========================================\n");

        try {
            if (onToken) {
                // Streaming mode
                const stream = await this.client.chat.completions.create({
                    model: 'gpt-4o-mini',
                    messages: messages,
                    stream: true,
                    temperature: 0.7,
                    max_tokens: 2000
                });

                let fullResponse = '';

                // Store abort function
                this.activeRequests.set(id, {
                    abort: () => {
                        console.log(`🛑 Aborting OpenAI request [${id}]`);
                        stream.controller.abort();
                        this.activeRequests.delete(id);
                    }
                });

                for await (const chunk of stream) {
                    const content = chunk.choices[0]?.delta?.content || '';
                    if (content) {
                        fullResponse += content;
                        onToken({ response: content });
                    }
                }

                this.activeRequests.delete(id);
                console.log(`🏁 OpenAI stream ended [${id}]`);

                return fullResponse;
            } else {
                // Non-streaming mode
                const completion = await this.client.chat.completions.create({
                    model: 'gpt-4o-mini',
                    messages: messages,
                    temperature: 0.7,
                    max_tokens: 2000
                });

                return completion.choices[0].message.content;
            }
        } catch (error) {
            console.error(`💥 OPENAI REQUEST ERROR [${id}]:`, error.message);
            this.activeRequests.delete(id);
            throw error;
        }
    }

    //--------------------------------------------------------
    // Abort a specific request by ID
    //--------------------------------------------------------
    abort(requestId) {
        const request = this.activeRequests.get(requestId);
        if (request) {
            request.abort();
            return true;
        }
        return false;
    }

    //--------------------------------------------------------
    // Transcribe audio using Whisper API
    //--------------------------------------------------------
    async transcribe(audioFilePath, options = {}) {
        try {
            const fs = require('fs');

            console.log('🎤 Transcribing with OpenAI Whisper API...');

            const transcription = await this.client.audio.transcriptions.create({
                file: fs.createReadStream(audioFilePath),
                model: 'whisper-1',
                language: options.language || 'en',
                prompt: options.prompt || '',
                response_format: options.responseFormat || 'text',
                temperature: options.temperature || 0
            });

            return transcription;
        } catch (error) {
            console.error('💥 OPENAI WHISPER ERROR:', error.message);
            throw error;
        }
    }
}

module.exports = new OpenAIClient();
