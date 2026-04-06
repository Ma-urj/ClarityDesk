const ollama = require("./ollamaClient");
const openAI = require("./openAIClient");
const configManager = require("../configManager");

class SummaryEngine {
    constructor() {
        this.model = "llama3.1:8b"; // Default model for Ollama
        this.lastSummary = "";
    }

    //------------------------------------------------------------
    // Generate a rolling summary (non-destructive)
    //------------------------------------------------------------
    async generateRolling(transcript) {
        if (!transcript || transcript.trim().length < 20) {
            return this.lastSummary || "";
        }

        const provider = configManager.getProvider('summary');
        const settings = configManager.getSettings('summary', provider);

        const prompt = `
You are an AI that summarizes meetings in real time.
Update and refine the summary below using the new transcript segment.

Meeting Transcript:
${transcript}

Current Summary:
${this.lastSummary}

Task:
- Improve or add missing points.
- Keep it concise.
- Keep formatting clean.
- Keep bullet points when needed.
- Do NOT hallucinate.
`;

        let result = "";

        if (provider === 'openai') {
            const messages = [
                { role: "system", content: "You are an expert meeting summarizer that provides concise, real-time summaries." },
                { role: "user", content: prompt }
            ];

            result = await openAI.chatCompletion(messages, (t) => {
                if (t.response) result += t.response;
            });
        } else {
            await ollama.generate(settings.model || this.model, prompt, (t) => {
                if (t.response) result += t.response;
            });
        }

        this.lastSummary = result.trim();
        return this.lastSummary;
    }

    //------------------------------------------------------------
    // Final summary at end of meeting
    //------------------------------------------------------------
    async generateFinal(transcript) {
        const provider = configManager.getProvider('summary');
        const settings = configManager.getSettings('summary', provider);

        const prompt = `
You are an expert meeting summarizer.

Write a highly accurate, structured, readable summary of the meeting below.

Meeting Transcript:
${transcript}

Provide:
- Short paragraph summary
- Key decisions
- Important discussion points
- Action items (if any)
- Follow-up questions
- Risks / blockers (if any)

Be concise and objective.
Do not invent information.
`;

        let result = "";

        if (provider === 'openai') {
            const messages = [
                { role: "system", content: "You are an expert meeting summarizer who creates structured, accurate summaries." },
                { role: "user", content: prompt }
            ];

            result = await openAI.chatCompletion(messages, (t) => {
                if (t.response) result += t.response;
            });
        } else {
            await ollama.generate(settings.model || this.model, prompt, (t) => {
                if (t.response) result += t.response;
            });
        }

        this.lastSummary = result.trim();
        return this.lastSummary;
    }

    getSummary() {
        return { summary: this.lastSummary };
    }
}

module.exports = new SummaryEngine();
