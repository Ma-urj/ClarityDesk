const fs = require("fs");
const path = require("path");
const https = require("https");
const EventEmitter = require("events");

class ModelManager extends EventEmitter {
    constructor() {
        super();

        this.registryPath = path.join(__dirname, "models.json");
        this.modelsDir = path.join(process.cwd(), "models");

        if (!fs.existsSync(this.modelsDir)) fs.mkdirSync(this.modelsDir);

        if (!fs.existsSync(this.registryPath)) {
            fs.writeFileSync(
                this.registryPath,
                JSON.stringify(
                    {
                        activeModel: "base.en",
                        available: {
                            "tiny.en": false,
                            "base.en": false,
                            "small.en": false,
                            "medium.en": false,
                            "large-v3": false,
                        },
                    },
                    null,
                    2
                )
            );
        }

        this.registry = JSON.parse(fs.readFileSync(this.registryPath));
    }

    // ------------------------------------------------------------
    // Get full registry
    // ------------------------------------------------------------
    getRegistry() {
        return this.registry;
    }

    saveRegistry() {
        fs.writeFileSync(this.registryPath, JSON.stringify(this.registry, null, 2));
    }

    // ------------------------------------------------------------
    // Model Metadata
    // ------------------------------------------------------------
    getModelInfo() {
        return [
            {
                id: "tiny.en",
                name: "Tiny (English)",
                filename: "ggml-tiny.en.bin",
                size: "39 MB",
                url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin",
            },
            {
                id: "base.en",
                name: "Base (English)",
                filename: "ggml-base.en.bin",
                size: "74 MB",
                url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin",
            },
            {
                id: "small.en",
                name: "Small (English)",
                filename: "ggml-small.en.bin",
                size: "244 MB",
                url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin",
            },
            {
                id: "medium.en",
                name: "Medium (English)",
                filename: "ggml-medium.en.bin",
                size: "769 MB",
                url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.en.bin",
            },
            {
                id: "large-v3",
                name: "Large-v3",
                filename: "ggml-large-v3.bin",
                size: "3.1 GB",
                url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3.bin",
            },
        ];
    }

    // ------------------------------------------------------------
    // Download Model with Progress (with redirect support)
    // ------------------------------------------------------------
    downloadModel(modelId) {
        return new Promise((resolve, reject) => {
            const info = this.getModelInfo().find((m) => m.id === modelId);
            if (!info) return reject("Invalid model id");

            const filePath = path.join(this.modelsDir, info.filename);
            console.log(`📥 Starting download for ${modelId}`);
            console.log(`📁 Models directory: ${this.modelsDir}`);
            console.log(`💾 File will be saved to: ${filePath}`);

            let file = null;

            const download = (url, redirectCount = 0) => {
                if (redirectCount > 5) {
                    if (file) file.close();
                    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
                    return reject(new Error("Too many redirects"));
                }

                // Create new write stream for this download attempt
                file = fs.createWriteStream(filePath);

                https.get(url, (res) => {
                    // Handle redirects
                    if (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) {
                        const redirectUrl = res.headers.location;
                        console.log(`Following redirect (${res.statusCode}) to: ${redirectUrl}`);
                        file.close();
                        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
                        return download(redirectUrl, redirectCount + 1);
                    }

                    if (res.statusCode !== 200) {
                        file.close();
                        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
                        return reject(new Error(`Failed to download: HTTP ${res.statusCode}`));
                    }

                    const totalLength = parseInt(res.headers["content-length"]);
                    let downloaded = 0;

                    console.log(`📊 Total file size: ${(totalLength / 1024 / 1024).toFixed(2)} MB`);

                    res.on("data", (chunk) => {
                        downloaded += chunk.length;
                        const percent = Math.floor((downloaded / totalLength) * 100);

                        this.emit("progress", {
                            model: modelId,
                            percent,
                        });

                        file.write(chunk);
                    });

                    res.on("end", () => {
                        file.end();

                        this.registry.available[modelId] = true;
                        this.saveRegistry();

                        console.log(`✅ Model ${modelId} downloaded successfully`);
                        resolve({
                            success: true,
                            path: filePath,
                        });
                    });

                    res.on("error", (err) => {
                        file.close();
                        if (fs.existsSync(filePath)) {
                            fs.unlinkSync(filePath);
                        }
                        reject(err);
                    });
                }).on("error", (err) => {
                    file.close();
                    if (fs.existsSync(filePath)) {
                        fs.unlinkSync(filePath);
                    }
                    reject(err);
                });
            };

            download(info.url);
        });
    }

    // ------------------------------------------------------------
    // Delete Model
    // ------------------------------------------------------------
    deleteModel(modelId) {
        const info = this.getModelInfo().find((m) => m.id === modelId);
        if (!info) return;

        const filePath = path.join(this.modelsDir, info.filename);

        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

        this.registry.available[modelId] = false;

        // If active model deleted → fallback to base.en
        if (this.registry.activeModel === modelId) {
            this.registry.activeModel = "base.en";
        }

        this.saveRegistry();
        return true;
    }

    // ------------------------------------------------------------
    // Set Active Model
    // ------------------------------------------------------------
    setActiveModel(modelId) {
        this.registry.activeModel = modelId;
        this.saveRegistry();
        return true;
    }

    // ------------------------------------------------------------
    // Get Active Model Path
    // ------------------------------------------------------------
    getActiveModelPath() {
        const modelId = this.registry.activeModel;
        const info = this.getModelInfo().find((m) => m.id === modelId);
        if (!info) return null;
        return path.join(this.modelsDir, info.filename);
    }
}

module.exports = new ModelManager();
