const embed = require("./embedEngine");
const ollama = require("./ollamaClient");

class HighlightsEngine {
    constructor() {
        this.model = "llama3.1:8b";
        this.memory = []; // stored embedded transcript segments
        this.highlights = [];
    }

    //------------------------------------------------------------
    // Accept live transcript segments (from Whisper)
    //------------------------------------------------------------
    async addSegments(segments) {
        const embedded = await embed.embedSegments(segments);
        this.memory.push(...embedded);
    }

    //------------------------------------------------------------
    // Extract highlights from transcript
    //------------------------------------------------------------
    async generateHighlights(transcript) {
        if (!transcript || transcript.trim().length < 50) {
            return [];
        }

        const prompt = `
Extract and rewrite the MOST IMPORTANT MOMENTS from this meeting.
Return concise bullet points only.

Transcript:
${transcript}

Rewrite these into:
- Key highlights
- Issues raised
- Decisions
- Commitments
- Anything noteworthy

No hallucinations.
`;

        let output = "";
        await ollama.generate(this.model, prompt, (t) => {
            if (t.response) output += t.response;
        });

        this.highlights = output.split("\n")
            .map(l => l.replace(/^-/, "").trim())
            .filter((x) => x.trim().length > 2);
        return this.highlights;
    }

    getHighlights() {
        return { highlights: this.highlights };
    }
}

module.exports = new HighlightsEngine();
