const ollama = require("./ollamaClient");

class EmbedEngine {
    constructor() {
        this.model = "nomic-embed-text";
    }

    //--------------------------------------------------------
    // Embed a single text
    //--------------------------------------------------------
    async embedText(text) {
        const res = await ollama.embed(this.model, text);
        return res?.embedding || [];
    }

    //--------------------------------------------------------
    // Embed transcript chunks (e.g., every paragraph)
    //--------------------------------------------------------
    async embedSegments(segments) {
        const results = [];

        for (const seg of segments) {
            const text = seg.speaker ? `${seg.speaker}: ${seg.text}` : seg.text;
            const emb = await this.embedText(text);

            results.push({
                text,
                embedding: emb,
            });
        }

        return results;
    }

    //--------------------------------------------------------
    // Compute similarity: cosine
    //--------------------------------------------------------
    cosine(a, b) {
        const dot = a.reduce((sum, v, i) => sum + v * b[i], 0);
        const magA = Math.sqrt(a.reduce((s, v) => s + v * v, 0));
        const magB = Math.sqrt(b.reduce((s, v) => s + v * v, 0));
        if (magA === 0 || magB === 0) return 0;
        return dot / (magA * magB);
    }

    //--------------------------------------------------------
    // Return top-k similar chunks
    //--------------------------------------------------------
    async search(query, memory, k = 5) {
        const qEmb = await this.embedText(query);

        const scored = memory
            .map((m) => ({
                ...m,
                score: this.cosine(qEmb, m.embedding),
            }))
            .sort((a, b) => b.score - a.score)
            .slice(0, k);

        return scored;
    }
}

module.exports = new EmbedEngine();
