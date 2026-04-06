const openAI = require("./openAIClient"); // OpenAI client for chat
const chatOllama = require("./chatOllamaClient"); // Ollama client for chat

class ChatEngine {
    constructor() {
        this.messagesOpenAI = [];  // conversation history in OpenAI format
        this.historyOllama = [];   // conversation history in Ollama format
        this.currentChatRequestId = null;  // Track current chat request
    }

    //------------------------------------------------------------
    // Main chat function with provider support
    //------------------------------------------------------------
    async chat(userInput, meetingTranscript = '') {
        const configManager = require("../configManager");
        const provider = configManager.getProvider('chat');
        const settings = configManager.getSettings('chat', provider);

        console.log(`[ChatEngine] Generating response with ${provider.toUpperCase()}...`);

        // Generate new request ID
        this.currentChatRequestId = `chat_${Date.now()}`;
        const requestId = this.currentChatRequestId;

        const systemPrompt = meetingTranscript.trim().length > 0
            ? `You are a knowledgeable AI assistant helping during a live meeting. Answer the user's question directly, accurately, and concisely — as if they asked you independently of any meeting context. Factual correctness comes first.\n\nThe meeting transcript below is background context only. Reference it solely if it adds genuinely useful context to the answer (e.g. the question is about something specific discussed). Never let transcript content distort or override your factual answer.\n\nMeeting transcript:\n"""\n${meetingTranscript.slice(-3000)}\n"""`
            : `You are a knowledgeable AI assistant. Answer questions directly, accurately, and concisely.`;

        let reply = "";

        try {
            if (provider === 'openai') {
                // Add user message to OpenAI conversation history
                this.messagesOpenAI.push({
                    role: "user",
                    content: userInput
                });

                // Use OpenAI for chat
                reply = await openAI.chatCompletion(
                    [
                        { role: "system", content: systemPrompt },
                        ...this.messagesOpenAI
                    ],
                    (t) => {
                        if (t.response) reply += t.response;
                    },
                    requestId
                );

                // Add assistant response to conversation history
                this.messagesOpenAI.push({
                    role: "assistant",
                    content: reply
                });
            } else {
                // Use Ollama for chat
                const prompt = `${systemPrompt}

Conversation History:
${this.historyOllama.join("\n")}

User: ${userInput}

AI:`;

                await chatOllama.generate(settings.model || "llama3.1:8b", prompt, (t) => {
                    if (t.response) reply += t.response;
                }, requestId);

                this.historyOllama.push(`User: ${userInput}`);
                this.historyOllama.push(`AI: ${reply}`);
            }
        } catch (error) {
            console.error("[ChatEngine] Error generating response:", error);
            if (error.message === "Request aborted" || error.message.includes("aborted")) {
                console.log("[ChatEngine] Request was aborted, not adding to history");
                // Remove the user message we just added since the request was aborted
                if (provider === 'openai') {
                    this.messagesOpenAI.pop();
                }
                throw error;
            }
            // Remove the user message for other errors too
            if (provider === 'openai') {
                this.messagesOpenAI.pop();
            }
            throw error;
        } finally {
            // Clear request ID if it's still the same one
            if (this.currentChatRequestId === requestId) {
                this.currentChatRequestId = null;
            }
        }

        console.log("[ChatEngine] Response generated successfully");
        return reply.trim();
    }

    //------------------------------------------------------------
    // Get chat history for UI
    //------------------------------------------------------------
    getHistory() {
        const configManager = require("../configManager");
        const provider = configManager.getProvider('chat');

        if (provider === 'openai') {
            // Convert OpenAI message format to string format for UI compatibility
            return this.messagesOpenAI.map(msg => {
                const role = msg.role === 'user' ? 'User' : 'AI';
                return `${role}: ${msg.content}`;
            });
        } else {
            return this.historyOllama;
        }
    }

    //------------------------------------------------------------
    // Clear chat history
    //------------------------------------------------------------
    clearHistory() {
        this.messagesOpenAI = [];
        this.historyOllama = [];
        console.log("[ChatEngine] Chat history cleared");
    }

    //------------------------------------------------------------
    // Abort current chat request
    //------------------------------------------------------------
    abortCurrentRequest() {
        if (this.currentChatRequestId) {
            const configManager = require("../configManager");
            const provider = configManager.getProvider('chat');

            console.log("[ChatEngine] Aborting current chat request:", this.currentChatRequestId);

            let success = false;
            if (provider === 'openai') {
                success = openAI.abort(this.currentChatRequestId);
            } else {
                success = chatOllama.abort(this.currentChatRequestId);
            }

            if (success) {
                this.currentChatRequestId = null;
            }
            return success;
        }
        return false;
    }
}

module.exports = new ChatEngine();
