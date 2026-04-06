const { spawn } = require("child_process");
const http = require("http");

class OllamaManager {
    constructor() {
        this.mainInstance = null; // Port 11434 (summary/insights)
        this.chatInstance = null; // Port 11435 (chat)
        this.mainPort = 11434;
        this.chatPort = 11435;
        // Track which instances were started by this app
        this.managedInstances = {
            main: false,  // true if we started it
            chat: false   // true if we started it
        };
    }

    /**
     * Check if Ollama is running on a specific port
     */
    async isRunning(port) {
        return new Promise((resolve) => {
            const options = {
                hostname: '127.0.0.1',
                port: port,
                path: '/api/tags',
                method: 'GET',
                timeout: 2000
            };

            const req = http.request(options, (res) => {
                resolve(res.statusCode === 200);
            });

            req.on('error', () => resolve(false));
            req.on('timeout', () => {
                req.destroy();
                resolve(false);
            });

            req.end();
        });
    }

    /**
     * Get the status of both Ollama instances
     */
    async getStatus() {
        const mainRunning = await this.isRunning(this.mainPort);
        const chatRunning = await this.isRunning(this.chatPort);

        return {
            main: {
                port: this.mainPort,
                running: mainRunning,
                managed: this.managedInstances.main,
                purpose: "Summary & Insights"
            },
            chat: {
                port: this.chatPort,
                running: chatRunning,
                managed: this.managedInstances.chat,
                purpose: "Chat"
            }
        };
    }

    /**
     * Start Ollama on the main port (11434)
     */
    async startMain() {
        if (await this.isRunning(this.mainPort)) {
            return {
                success: true,
                message: `Ollama already running on port ${this.mainPort} (externally managed)`,
                alreadyRunning: true
            };
        }

        try {
            // Start Ollama with default port
            this.mainInstance = spawn('ollama', ['serve'], {
                detached: true,
                stdio: 'ignore',
                env: { ...process.env, OLLAMA_HOST: `127.0.0.1:${this.mainPort}` }
            });

            this.mainInstance.unref();

            // Wait a bit for the server to start
            await this.waitForStart(this.mainPort, 10000);

            // Mark as managed by this app
            this.managedInstances.main = true;

            return { success: true, message: `Ollama started on port ${this.mainPort}` };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Start Ollama on the chat port (11435)
     */
    async startChat() {
        if (await this.isRunning(this.chatPort)) {
            return {
                success: true,
                message: `Ollama already running on port ${this.chatPort} (externally managed)`,
                alreadyRunning: true
            };
        }

        try {
            // Start Ollama with custom port for chat
            this.chatInstance = spawn('ollama', ['serve'], {
                detached: true,
                stdio: 'ignore',
                env: { ...process.env, OLLAMA_HOST: `127.0.0.1:${this.chatPort}` }
            });

            this.chatInstance.unref();

            // Wait a bit for the server to start
            await this.waitForStart(this.chatPort, 10000);

            // Mark as managed by this app
            this.managedInstances.chat = true;

            return { success: true, message: `Ollama started on port ${this.chatPort}` };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Start both Ollama instances
     */
    async startBoth() {
        const results = await Promise.all([
            this.startMain(),
            this.startChat()
        ]);

        const allSuccess = results.every(r => r.success);
        const messages = results.map(r => r.message || r.error).join(', ');

        return {
            success: allSuccess,
            message: messages,
            details: {
                main: results[0],
                chat: results[1]
            }
        };
    }

    /**
     * Stop Ollama on a specific port
     */
    async stop(port) {
        if (!(await this.isRunning(port))) {
            return { success: true, message: `Ollama not running on port ${port}` };
        }

        try {
            // On Windows, use taskkill to stop the process
            if (process.platform === 'win32') {
                const { exec } = require('child_process');
                const command = `for /f "tokens=5" %a in ('netstat -aon ^| find ":${port}" ^| find "LISTENING"') do taskkill /F /PID %a`;

                await new Promise((resolve, reject) => {
                    exec(command, (error, stdout, stderr) => {
                        if (error && !error.message.includes('not found')) {
                            reject(error);
                        } else {
                            resolve();
                        }
                    });
                });
            } else {
                // On Unix-like systems, use lsof and kill
                const { exec } = require('child_process');
                const command = `lsof -ti:${port} | xargs kill -9`;

                await new Promise((resolve, reject) => {
                    exec(command, (error) => {
                        if (error) reject(error);
                        else resolve();
                    });
                });
            }

            return { success: true, message: `Ollama stopped on port ${port}` };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Stop the main Ollama instance (only if managed by this app)
     */
    async stopMain() {
        if (!this.managedInstances.main) {
            return {
                success: false,
                error: `Cannot stop Ollama on port ${this.mainPort} - not managed by this app. It was started externally.`
            };
        }

        const result = await this.stop(this.mainPort);
        if (result.success) {
            this.managedInstances.main = false;
        }
        return result;
    }

    /**
     * Stop the chat Ollama instance (always allowed, regardless of who started it)
     */
    async stopChat() {
        const result = await this.stop(this.chatPort);
        if (result.success) {
            this.managedInstances.chat = false;
        }
        return result;
    }

    /**
     * Stop both Ollama instances
     */
    async stopBoth() {
        const results = await Promise.all([
            this.stopMain(),
            this.stopChat()
        ]);

        const allSuccess = results.every(r => r.success);
        const messages = results.map(r => r.message || r.error).join(', ');

        return {
            success: allSuccess,
            message: messages,
            details: {
                main: results[0],
                chat: results[1]
            }
        };
    }

    /**
     * Wait for Ollama to start on a specific port
     */
    async waitForStart(port, timeout = 10000) {
        const startTime = Date.now();

        while (Date.now() - startTime < timeout) {
            if (await this.isRunning(port)) {
                return true;
            }
            await new Promise(resolve => setTimeout(resolve, 500));
        }

        throw new Error(`Ollama failed to start on port ${port} within ${timeout}ms`);
    }
}

module.exports = new OllamaManager();
