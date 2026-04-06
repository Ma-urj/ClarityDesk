const http = require("http");

class OllamaClient {
    constructor() {
        this.host = "127.0.0.1";
        this.port = 11434; // Ollama default
        this.activeRequests = new Map(); // Track active requests by ID
        this.requestIdCounter = 0;
    }

    //--------------------------------------------------------
    // Low-level request wrapper with streaming support
    //--------------------------------------------------------
    request(path, body, onToken, requestId = null) {
        return new Promise((resolve, reject) => {
            const data = JSON.stringify(body);
            const id = requestId || `req_${this.requestIdCounter++}`;

            const opts = {
                hostname: this.host,
                port: this.port,
                path,
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Content-Length": data.length,
                }
            };

            const req = http.request(opts, (res) => {
                let buffer = "";
                let isAborted = false;

                res.on("data", (chunk) => {
                    if (isAborted) return;

                    buffer += chunk.toString();

                    const parts = buffer.split("\n");
                    buffer = parts.pop();

                    for (const p of parts) {
                        if (!p.trim()) continue;

                        try {
                            const json = JSON.parse(p);

                            if (json.done) {
                                this.activeRequests.delete(id);
                                resolve(json);
                            } else if (onToken) {
                                onToken(json);
                            }
                        } catch (e) {
                            console.log("❌ JSON parse error:", e.message);
                        }
                    }
                });

                res.on("end", () => {
                    this.activeRequests.delete(id);
                    if (!isAborted) {
                        resolve(null);
                    }
                });

                // Store abort function
                this.activeRequests.set(id, {
                    abort: () => {
                        isAborted = true;
                        req.destroy();
                        res.destroy();
                        this.activeRequests.delete(id);
                        reject(new Error("Request aborted"));
                    }
                });
            });

            req.on("error", (err) => {
                console.error("💥 OLLAMA REQUEST ERROR:", err.message);
                this.activeRequests.delete(id);
                reject(err);
            });

            req.write(data);
            req.end();
        });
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
    // Generate text via Llama (streaming optional)
    //--------------------------------------------------------
    async generate(model, prompt, onToken, requestId = null) {
        return this.request("/api/generate", {
            model,
            prompt,
            stream: true
        }, onToken, requestId);
    }

    //--------------------------------------------------------
    // Embeddings for semantic search
    //--------------------------------------------------------
    async embed(model, text) {
        return this.request("/api/embeddings", {
            model,
            prompt: text
        });
    }
}

module.exports = new OllamaClient();
