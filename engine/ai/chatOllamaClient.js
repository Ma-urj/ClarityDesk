const http = require("http");

/**
 * Dedicated Ollama Client for Chat
 * Uses a separate Ollama instance on port 11435 to avoid resource conflicts
 * with the main Ollama instance used for transcription, summaries, and insights
 */
class ChatOllamaClient {
    constructor() {
        this.host = "127.0.0.1";
        this.port = 11435; // Different port from main Ollama (11434)
        this.activeRequests = new Map();
        this.requestIdCounter = 0;
    }

    //--------------------------------------------------------
    // Low-level request wrapper with streaming support
    //--------------------------------------------------------
    request(path, body, onToken, requestId = null) {
        return new Promise((resolve, reject) => {
            const data = JSON.stringify(body);
            const id = requestId || `chat_req_${this.requestIdCounter++}`;

            console.log(`\n========= CHAT OLLAMA REQUEST START [${id}] =========`);
            console.log("POST", `${this.host}:${this.port}${path}`);
            console.log("Model:", body.model);
            console.log("========================================\n");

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
                console.log(`➡️ Chat Ollama response status [${id}]:`, res.statusCode);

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
                            console.log(`❌ Chat Ollama JSON parse error [${id}]:`, e.message);
                        }
                    }
                });

                res.on("end", () => {
                    console.log(`🏁 Chat Ollama stream ended [${id}].`);
                    this.activeRequests.delete(id);
                    if (!isAborted) {
                        resolve(null);
                    }
                });

                // Store abort function
                this.activeRequests.set(id, {
                    abort: () => {
                        console.log(`🛑 Aborting chat request [${id}]`);
                        isAborted = true;
                        req.destroy();
                        res.destroy();
                        this.activeRequests.delete(id);
                        reject(new Error("Request aborted"));
                    }
                });
            });

            req.on("error", (err) => {
                console.error(`💥 CHAT OLLAMA REQUEST ERROR [${id}]:`, err.message);
                console.error("Make sure a second Ollama instance is running on port 11435");
                console.error("You can start it with: OLLAMA_HOST=127.0.0.1:11435 ollama serve");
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
    // Generate text via Llama (streaming)
    //--------------------------------------------------------
    async generate(model, prompt, onToken, requestId = null) {
        return this.request("/api/generate", {
            model,
            prompt,
            stream: true
        }, onToken, requestId);
    }

    //--------------------------------------------------------
    // Check if chat Ollama instance is available
    //--------------------------------------------------------
    async healthCheck() {
        return new Promise((resolve) => {
            const req = http.request({
                hostname: this.host,
                port: this.port,
                path: "/api/tags",
                method: "GET",
                timeout: 2000
            }, (res) => {
                resolve(res.statusCode === 200);
            });

            req.on("error", () => {
                resolve(false);
            });

            req.on("timeout", () => {
                req.destroy();
                resolve(false);
            });

            req.end();
        });
    }
}

module.exports = new ChatOllamaClient();
