const fs = require("fs");
const path = require("path");
const EventEmitter = require("events");

class ConfigManager extends EventEmitter {
    constructor() {
        super();
        this.configPath = path.join(__dirname, "config.json");
        this.loadConfig();
    }

    // Load configuration from file
    loadConfig() {
        try {
            if (fs.existsSync(this.configPath)) {
                const data = fs.readFileSync(this.configPath, 'utf8');
                this.config = JSON.parse(data);
            } else {
                // Default configuration
                this.config = {
                    whisperProvider: "openai",
                    chatProvider: "openai",
                    insightsProvider: "ollama",
                    summaryProvider: "ollama",
                    hotkeys: {
                        toggleWindow: "Ctrl+Shift+H",
                        transcript: "Ctrl+1",
                        summary: "Ctrl+2",
                        insights: "Ctrl+3",
                        highlights: "Ctrl+4",
                        chat: "Ctrl+5",
                        settings: "Ctrl+6"
                    },
                    whisperSettings: {
                        openai: {
                            model: "whisper-1",
                            temperature: 0,
                            responseFormat: "text"
                        },
                        ollama: {
                            model: "base.en"
                        }
                    },
                    chatSettings: {
                        openai: {
                            model: "gpt-4o-mini",
                            temperature: 0.7,
                            maxTokens: 2000
                        },
                        ollama: {
                            model: "llama3.1:8b"
                        }
                    },
                    insightsSettings: {
                        ollama: {
                            model: "llama3.1:8b"
                        }
                    },
                    summarySettings: {
                        ollama: {
                            model: "llama3.1:8b"
                        }
                    }
                };
                this.saveConfig();
            }
            console.log('✅ Configuration loaded successfully');
        } catch (error) {
            console.error('❌ Error loading configuration:', error);
            throw error;
        }
    }

    // Save configuration to file
    saveConfig() {
        try {
            fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 4));
            this.emit('config-changed', this.config);
            console.log('✅ Configuration saved successfully');
        } catch (error) {
            console.error('❌ Error saving configuration:', error);
            throw error;
        }
    }

    // Get provider for a specific service
    getProvider(service) {
        const providerKey = `${service}Provider`;
        return this.config[providerKey] || 'ollama';
    }

    // Set provider for a specific service
    setProvider(service, provider) {
        const providerKey = `${service}Provider`;
        if (provider !== 'openai' && provider !== 'ollama' && provider !== 'openai-realtime') {
            throw new Error(`Invalid provider: ${provider}. Must be 'openai', 'openai-realtime', or 'ollama'`);
        }
        this.config[providerKey] = provider;
        this.saveConfig();
        console.log(`✅ ${service} provider set to: ${provider}`);
    }

    // Get settings for a specific service and provider
    getSettings(service, provider = null) {
        const actualProvider = provider || this.getProvider(service);
        const settingsKey = `${service}Settings`;
        return this.config[settingsKey]?.[actualProvider] || {};
    }

    // Update settings for a specific service and provider
    updateSettings(service, provider, settings) {
        const settingsKey = `${service}Settings`;
        if (!this.config[settingsKey]) {
            this.config[settingsKey] = {};
        }
        if (!this.config[settingsKey][provider]) {
            this.config[settingsKey][provider] = {};
        }
        this.config[settingsKey][provider] = {
            ...this.config[settingsKey][provider],
            ...settings
        };
        this.saveConfig();
        console.log(`✅ ${service} settings updated for ${provider}`);
    }

    // Get full configuration
    getConfig() {
        return { ...this.config };
    }

    // Get configuration summary for UI
    getSummary() {
        return {
            whisper: {
                provider: this.getProvider('whisper'),
                settings: this.getSettings('whisper')
            },
            chat: {
                provider: this.getProvider('chat'),
                settings: this.getSettings('chat')
            },
            insights: {
                provider: this.getProvider('insights'),
                settings: this.getSettings('insights')
            },
            summary: {
                provider: this.getProvider('summary'),
                settings: this.getSettings('summary')
            }
        };
    }

    // Get OpenAI API key status (masked)
    getApiKeyStatus() {
        const envPath = path.join(process.cwd(), '.env');
        try {
            if (fs.existsSync(envPath)) {
                const envContent = fs.readFileSync(envPath, 'utf8');
                const match = envContent.match(/OPENAI_API_KEY=(.+)/);
                if (match && match[1].trim().length > 0) {
                    return {
                        exists: true,
                        masked: '****************************'
                    };
                }
            }
            return { exists: false, masked: '' };
        } catch (error) {
            console.error('Error reading API key:', error);
            return { exists: false, masked: '' };
        }
    }

    // Update OpenAI API key in .env file
    updateApiKey(newKey) {
        const envPath = path.join(process.cwd(), '.env');
        try {
            let envContent = '';

            // Read existing .env content if it exists
            if (fs.existsSync(envPath)) {
                envContent = fs.readFileSync(envPath, 'utf8');
            }

            // Update or add OPENAI_API_KEY
            if (envContent.includes('OPENAI_API_KEY=')) {
                envContent = envContent.replace(
                    /OPENAI_API_KEY=.*/,
                    `OPENAI_API_KEY=${newKey}`
                );
            } else {
                if (envContent && !envContent.endsWith('\n')) {
                    envContent += '\n';
                }
                envContent += `OPENAI_API_KEY=${newKey}\n`;
            }

            // Write back to .env file
            fs.writeFileSync(envPath, envContent, 'utf8');

            // Update process.env for current session
            process.env.OPENAI_API_KEY = newKey;

            console.log('✅ OpenAI API key updated successfully');
            return { success: true };
        } catch (error) {
            console.error('❌ Error updating API key:', error);
            return { success: false, error: error.message };
        }
    }

    // Get hotkeys
    getHotkeys() {
        return this.config.hotkeys || {
            toggleWindow: "Ctrl+Shift+H",
            transcript: "Ctrl+1",
            summary: "Ctrl+2",
            insights: "Ctrl+3",
            highlights: "Ctrl+4",
            chat: "Ctrl+5",
            settings: "Ctrl+6"
        };
    }

    // Update hotkey
    updateHotkey(action, newHotkey) {
        if (!this.config.hotkeys) {
            this.config.hotkeys = {};
        }
        this.config.hotkeys[action] = newHotkey;
        this.saveConfig();
        this.emit('hotkeys-changed', this.config.hotkeys);
        console.log(`✅ Hotkey for ${action} updated to: ${newHotkey}`);
        return { success: true };
    }
}

module.exports = new ConfigManager();
