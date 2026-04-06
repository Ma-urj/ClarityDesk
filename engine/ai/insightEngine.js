const ollama = require("./ollamaClient");
const openAI = require("./openAIClient");
const configManager = require("../configManager");

class InsightsEngine {
    constructor() {
        this.model = "llama3.1:8b"; // Default model for Ollama
        this.cached = [];
    }

    // -------------------------------------------------------
    // Internal helper: Call AI provider with correct format
    // -------------------------------------------------------
    async runAI(prompt) {
        let text = "";
        const provider = configManager.getProvider('insights');
        const settings = configManager.getSettings('insights', provider);

        try {
            if (provider === 'openai') {
                const messages = [
                    { role: "system", content: "You are an expert meeting analyst who generates insightful questions based on discussions." },
                    { role: "user", content: prompt }
                ];

                text = await openAI.chatCompletion(messages, (chunk) => {
                    if (chunk && chunk.response) text += chunk.response;
                });
            } else {
                await ollama.generate(
                    settings.model || this.model,
                    prompt,
                    (chunk) => {
                        if (chunk && chunk.response) text += chunk.response;
                    }
                );
            }
        } catch (err) {
            console.error(`${provider.toUpperCase()} ERROR:`, err);
            return "";
        }

        return text.trim();
    }

    // -------------------------------------------------------
    // Final insights when recording stops
    // -------------------------------------------------------
    async generate(transcript) {
        const prompt = `
Analyze the transcript and generate two types of questions:

1. FOLLOW-UP QUESTIONS (for after the meeting):
   - Questions to clarify what was discussed
   - Topics that need more research
   - Action items to investigate
   - Unclear points needing follow-up

2. IN-MEETING QUESTIONS (context-based prompts during discussion):
   - If Java is mentioned: "What are the best practices for Java memory management?"
   - If microservices discussed: "What are the key challenges in microservices architecture?"
   - Technical topics that might come up: relevant prompts to ask
   - Quick reference questions based on current context

Transcript:
${transcript}

Output format (STRICT):
FOLLOW-UP:
- [question 1]
- [question 2]

IN-MEETING:
- [question 1]
- [question 2]

Generate 3-5 questions per category. Keep them short and actionable.
`;

        const text = await this.runAI(prompt);

        // Parse the categorized output
        const followUpQuestions = [];
        const inMeetingQuestions = [];

        const lines = text.split("\n").map(x => x.trim());
        let currentCategory = null;

        for (const line of lines) {
            if (line.toUpperCase().includes("FOLLOW-UP") || line.toUpperCase().includes("FOLLOW UP")) {
                currentCategory = "followUp";
            } else if (line.toUpperCase().includes("IN-MEETING") || line.toUpperCase().includes("IN MEETING")) {
                currentCategory = "inMeeting";
            } else if (line.length > 4) {
                const cleaned = line.replace(/^[-*•]/, "").replace(/^\d+\.?\s*/, "").trim();
                if (cleaned.length > 4) {
                    if (currentCategory === "followUp") {
                        followUpQuestions.push(cleaned);
                    } else if (currentCategory === "inMeeting") {
                        inMeetingQuestions.push(cleaned);
                    }
                }
            }
        }

        // Cache both categories
        this.cached = {
            followUp: followUpQuestions,
            inMeeting: inMeetingQuestions
        };

        return this.cached;
    }

    // -------------------------------------------------------
    // Rolling real-time insights
    // -------------------------------------------------------
    async generateRolling(transcript) {
        if (!transcript || transcript.length < 20) {
            return this.cached;
        }

        const prompt = `
Analyze the ongoing transcript and categorize questions:

1. FOLLOW-UP: Questions for clarification after the meeting
2. IN-MEETING: Context-based prompts (e.g., if Java mentioned, suggest "What are Java best practices?")

Transcript:
${transcript}

Output format (STRICT):
FOLLOW-UP:
- [question 1]

IN-MEETING:
- [question 1]

Generate 2-3 questions per category.
`;

        const text = await this.runAI(prompt);

        // Parse the categorized output
        const followUpQuestions = [];
        const inMeetingQuestions = [];

        const lines = text.split("\n").map(x => x.trim());
        let currentCategory = null;

        for (const line of lines) {
            if (line.toUpperCase().includes("FOLLOW-UP") || line.toUpperCase().includes("FOLLOW UP")) {
                currentCategory = "followUp";
            } else if (line.toUpperCase().includes("IN-MEETING") || line.toUpperCase().includes("IN MEETING")) {
                currentCategory = "inMeeting";
            } else if (line.length > 4) {
                const cleaned = line.replace(/^[-*•]/, "").replace(/^\d+\.?\s*/, "").trim();
                if (cleaned.length > 4) {
                    if (currentCategory === "followUp") {
                        followUpQuestions.push(cleaned);
                    } else if (currentCategory === "inMeeting") {
                        inMeetingQuestions.push(cleaned);
                    }
                }
            }
        }

        // Merge with cached, dedupe, keep last 7 per category
        const existingFollowUp = Array.isArray(this.cached?.followUp) ? this.cached.followUp : [];
        const existingInMeeting = Array.isArray(this.cached?.inMeeting) ? this.cached.inMeeting : [];

        this.cached = {
            followUp: [...new Set([...existingFollowUp, ...followUpQuestions])].slice(-7),
            inMeeting: [...new Set([...existingInMeeting, ...inMeetingQuestions])].slice(-7)
        };

        return this.cached;
    }

    getInsights() {
        return this.cached;
    }
}

module.exports = new InsightsEngine();
