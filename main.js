require('dotenv').config();
const { app, BrowserWindow, ipcMain, screen, globalShortcut } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const portAudio = require("naudiodon");
const localShortcut = require("electron-localshortcut");
globalThis.File = require("node:buffer").File;


// Engine imports
const modelManager = require("./engine/modelManager");
const configManager = require("./engine/configManager");
const ollamaManager = require("./engine/ollamaManager");
const whisperEngine = require("./engine/whisper");
const summaryEngine = require("./engine/ai/summaryEngine");
const insightsEngine = require("./engine/ai/insightEngine");
const highlightsEngine = require("./engine/ai/highlightsEngine");
const chatEngine = require("./engine/ai/chatEngine");

// ---------------------------------------------------------
// WINDOWS
// ---------------------------------------------------------
let overlayWindow = null;
let dashboardWindow = null;

// ---------------------------------------------------------
// TRANSCRIPTION STATE
// ---------------------------------------------------------
let isRecording = false;
let lastInsightTime = 0;
const INSIGHT_INTERVAL = 3000; // Generate insights every 3 seconds for better relevance


const whisperBinary = path.join(__dirname, 'whisper', 'main.exe');

// Create Dashboard
function createDashboard() {
    dashboardWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 1000,
        minHeight: 700,
        show: false,
        backgroundColor: "#00000000",
        titleBarStyle: "hiddenInset",
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    dashboardWindow.loadFile("dashboard/dashboard.html");
}

// Create Overlay
function createOverlay() {
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;

    overlayWindow = new BrowserWindow({
        width: 930,
        height: height,
        x: Math.floor((width - 620) / 2) - 310, // shift left so main panel stays at same screen position
        y: 0,
        frame: false,
        transparent: true,
        resizable: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        hasShadow: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    // Make window invisible to screen sharing and screen recording
    // Can be disabled with: npm start -- --allow-recording
    const ALLOW_RECORDING = process.argv.includes('--allow-recording');
    overlayWindow.setContentProtection(!ALLOW_RECORDING);

    overlayWindow.loadFile("overlay/overlay.html");

    // Prevent window from closing, just hide it
    overlayWindow.on('close', (event) => {
        if (!app.isQuitting) {
            event.preventDefault();
            overlayWindow.hide();
        }
    });

    // Setup local shortcuts for panels when window is ready
    overlayWindow.webContents.on('did-finish-load', () => {
        setupLocalShortcuts();
    });
}

// Setup local keyboard shortcuts for panel navigation
function setupLocalShortcuts() {
    if (!overlayWindow) return;

    // Unregister all previous shortcuts
    localShortcut.unregisterAll(overlayWindow);

    const hotkeys = configManager.getHotkeys();

    // Register panel shortcuts
    const panels = ['transcript', 'summary', 'insights', 'highlights', 'chat', 'settings'];
    panels.forEach(panel => {
        if (hotkeys[panel]) {
            localShortcut.register(overlayWindow, hotkeys[panel], () => {
                overlayWindow.webContents.send('open-panel', panel);
            });
        }
    });

}

// Toggle overlay window visibility
function toggleOverlayWindow() {
    if (!overlayWindow) return;

    if (overlayWindow.isVisible()) {
        overlayWindow.hide();
    } else {
        overlayWindow.show();
        overlayWindow.focus();
    }
}

// ---------------------------------------------------------
// APP READY
// ---------------------------------------------------------
app.whenReady().then(() => {
    createDashboard();
    createOverlay();

    // Register global shortcut for toggling overlay window
    const hotkeys = configManager.getHotkeys();
    if (hotkeys.toggleWindow) {
        const registered = globalShortcut.register(hotkeys.toggleWindow, () => {
            toggleOverlayWindow();
        });

        if (registered) {
        } else {
        }
    }

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createDashboard();
            createOverlay();
        }
    });
});

app.on("window-all-closed", () => {
    // Don't quit on window close, keep running in background
    // Only quit when user explicitly quits
});

app.on('before-quit', async () => {
    app.isQuitting = true;
    globalShortcut.unregisterAll();

    // Stop any Ollama instances that were started by this app
    await ollamaManager.stopBoth();
});

app.on('will-quit', () => {
    globalShortcut.unregisterAll();
});

// ---------------------------------------------------------
// WHISPER HELPERS (v4 style - simple, no speaker detection)
// ---------------------------------------------------------
function createWavHeader(dataLength, sampleRate, channels, bitsPerSample) {
    const buffer = Buffer.alloc(44);
    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + dataLength, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20); // PCM
    buffer.writeUInt16LE(channels, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * channels * bitsPerSample / 8, 28);
    buffer.writeUInt16LE(channels * bitsPerSample / 8, 32);
    buffer.writeUInt16LE(bitsPerSample, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(dataLength, 40);
    return buffer;
}

function transcribeWithWhisper(audioPath, modelPath, options = {}) {
    return new Promise((resolve, reject) => {
        const args = [
            '-m', modelPath,
            '-f', audioPath,
            '-t', '2', // Reduced from 4 to 2 threads for faster single-chunk processing
            '-l', 'en',
            '--no-timestamps',
            '-bs', '5',
            '-bo', '5',
            '-mc', '-1',
            '--entropy-thold', '2.4',
            '--logprob-thold', '-1.0',
        ];

        if (options.promptContext && options.promptContext.length > 0) {
            args.push('--prompt', options.promptContext);
        }


        const whisper = spawn(whisperBinary, args);
        let stdout = '';
        let stderr = '';

        whisper.stdout.on('data', (data) => {
            stdout += data.toString();
        });

        whisper.stderr.on('data', (data) => {
            stderr += data.toString();
        });

        whisper.on('close', (code) => {
            if (code !== 0) {
                console.error('Whisper error:', stderr);
                reject(new Error(`Whisper exited with code ${code}`));
            } else {
                const lines = stdout.split('\n');
                const transcription = lines
                    .filter(line => !line.includes('[') && line.trim().length > 0)
                    .join(' ')
                    .trim();

                resolve(transcription);
            }
        });

        whisper.on('error', (error) => {
            reject(error);
        });
    });
}

// ---------------------------------------------------------
// RECORDING IPC (v4 style)
// ---------------------------------------------------------
// Setup whisperEngine event listeners
whisperEngine.on("update", (data) => {
    overlayWindow?.webContents.send('transcription:update', {
        text: data.text,
        fullText: data.fullText,
        timestamp: Date.now(),
        speaker: data.speaker,
        speakerChanged: data.speakerChanged,
        isPartial: true
    });

    // Send full transcript for question extraction — deduplication is handled in the overlay
    overlayWindow?.webContents.send('questions:update', data.fullText);

    // Feed to AI engines (run in background, don't block transcription)
    summaryEngine.generateRolling(data.fullText).then(() => {
        overlayWindow?.webContents.send('summary:update', summaryEngine.getSummary());
    }).catch(err => console.error('Summary generation error:', err));

    // Generate insights every 3 seconds for better relevance
    const now = Date.now();
    if (now - lastInsightTime >= INSIGHT_INTERVAL) {
        lastInsightTime = now;

        insightsEngine.generateRolling(data.fullText)
            .then((insights) => {
                overlayWindow?.webContents.send("insights:update", insights);
            })
            .catch(err => console.error('Insights generation error:', err));
    }
});

whisperEngine.on("final", (data) => {
    overlayWindow?.webContents.send('transcription:final', {
        text: data.text,
        segments: data.segments,
        speakerCount: data.speakerCount
    });

    // Generate final insights
    insightsEngine.generate(data.text).then((insights) => {
        overlayWindow?.webContents.send("insights:update", insights);
    }).catch(err => console.error('Final insights error:', err));
});

ipcMain.handle('ai:startRecording', async (event) => {
    if (isRecording) {
        return { success: false, error: 'Already recording' };
    }

    try {
        // Check if using Ollama provider for whisper, validate model
        const provider = configManager.getProvider('whisper');
        if (provider === 'ollama') {
            const currentModelPath = modelManager.getActiveModelPath();
            if (!currentModelPath || !fs.existsSync(currentModelPath)) {
                throw new Error('No model selected or model file not found. Please download a model in Settings.');
            }
        }

        isRecording = true;
        lastInsightTime = 0;
        await whisperEngine.startRecording();

        return { success: true };
    } catch (error) {
        isRecording = false;
        console.error('Failed to start recording:', error);
        throw error;
    }
});

ipcMain.handle('ai:stopRecording', async () => {
    if (!isRecording) {
        return { success: false, error: 'Not recording' };
    }

    try {
        isRecording = false;

        await whisperEngine.stopRecording();

        // Get final transcript
        const transcriptData = whisperEngine.getTranscript();
        const fullTranscript = transcriptData.transcript;

        // Generate final AI outputs in parallel for speed
        const [summary, insights, highlights] = await Promise.all([
            summaryEngine.generateFinal(fullTranscript),
            insightsEngine.generate(fullTranscript),
            highlightsEngine.generateHighlights(fullTranscript)
        ]);

        overlayWindow?.webContents.send('summary:update', { summary });
        overlayWindow?.webContents.send('insights:update', insights);
        overlayWindow?.webContents.send('highlights:update', { highlights });

        return { success: true };
    } catch (error) {
        console.error('âŒ Failed to stop recording:', error);
        isRecording = false;
        throw error;
    }
});

// ---------------------------------------------------------
// GET HANDLERS
// ---------------------------------------------------------
ipcMain.handle("ai:getTranscript", () => {
    return whisperEngine.getTranscript();
});

ipcMain.handle("ai:getSummary", () => summaryEngine.getSummary());
ipcMain.handle("ai:getInsights", () => insightsEngine.getInsights());
ipcMain.handle("ai:getHighlights", () => highlightsEngine.getHighlights());

ipcMain.handle("ai:chat", async (_, message) => {
    const transcriptData = whisperEngine.getTranscript();
    return chatEngine.chat(message, transcriptData.transcript || '');
});

ipcMain.handle("ai:abortChat", () => {
    const success = chatEngine.abortCurrentRequest();
    return { success };
});

ipcMain.handle("ai:getChatHistory", () => {
    return chatEngine.getHistory();
});

ipcMain.handle("ai:clearChatHistory", () => {
    chatEngine.clearHistory();
    return { success: true };
});

// ---------------------------------------------------------
// MODEL MANAGER IPC
// ---------------------------------------------------------
ipcMain.handle("models:getRegistry", () => modelManager.getRegistry());
ipcMain.handle("models:download", (_, id) => modelManager.downloadModel(id));
ipcMain.handle("models:delete", (_, id) => modelManager.deleteModel(id));
ipcMain.handle("models:setActive", (_, id) => modelManager.setActiveModel(id));

modelManager.on("progress", (p) => {
    overlayWindow?.webContents.send("models:downloadProgress", p);
    dashboardWindow?.webContents.send("models:downloadProgress", p);
});

// ---------------------------------------------------------
// CONFIG MANAGER IPC (Provider Switching)
// ---------------------------------------------------------
ipcMain.handle("config:getConfig", () => {
    return configManager.getSummary();
});

ipcMain.handle("config:setProvider", (_, service, provider) => {
    try {
        configManager.setProvider(service, provider);
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle("config:getProvider", (_, service) => {
    return configManager.getProvider(service);
});

ipcMain.handle("config:getApiKeyStatus", () => {
    return configManager.getApiKeyStatus();
});

ipcMain.handle("config:updateApiKey", (_, newKey) => {
    return configManager.updateApiKey(newKey);
});

ipcMain.handle("config:getHotkeys", () => {
    return configManager.getHotkeys();
});

ipcMain.handle("config:updateHotkey", (_, action, newHotkey) => {
    try {
        const result = configManager.updateHotkey(action, newHotkey);

        // Re-register shortcuts with new hotkeys
        if (action === 'toggleWindow') {
            // Re-register global shortcut
            globalShortcut.unregisterAll();
            const registered = globalShortcut.register(newHotkey, () => {
                toggleOverlayWindow();
            });

            if (!registered) {
                return { success: false, error: 'Failed to register global shortcut' };
            }
        } else {
            // Re-register local shortcuts
            setupLocalShortcuts();
        }

        return result;
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle("config:updateSettings", (_, service, provider, settings) => {
    try {
        configManager.updateSettings(service, provider, settings);
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// ---------------------------------------------------------
// OLLAMA MANAGER IPC (Start/Stop Ollama Instances)
// ---------------------------------------------------------
ipcMain.handle("ollama:getStatus", async () => {
    return await ollamaManager.getStatus();
});

ipcMain.handle("ollama:startMain", async () => {
    return await ollamaManager.startMain();
});

ipcMain.handle("ollama:startChat", async () => {
    return await ollamaManager.startChat();
});

ipcMain.handle("ollama:startBoth", async () => {
    return await ollamaManager.startBoth();
});

ipcMain.handle("ollama:stopMain", async () => {
    return await ollamaManager.stopMain();
});

ipcMain.handle("ollama:stopChat", async () => {
    return await ollamaManager.stopChat();
});

ipcMain.handle("ollama:stopBoth", async () => {
    return await ollamaManager.stopBoth();
});

// Handle window close (hide to background)
ipcMain.handle("window:hide", () => {
    if (overlayWindow) {
        overlayWindow.hide();
        return { success: true };
    }
    return { success: false };
});

// Handle app quit
ipcMain.handle("app:quit", () => {
    app.isQuitting = true;
    app.quit();
});

configManager.on("config-changed", (config) => {
    overlayWindow?.webContents.send("config:changed", config);
    dashboardWindow?.webContents.send("config:changed", config);
});

configManager.on("hotkeys-changed", () => {
    overlayWindow?.webContents.send("hotkeys:changed");
});
