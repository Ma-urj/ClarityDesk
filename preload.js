const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("liveAPI", {
    start: () => ipcRenderer.invoke("start-recording"),
    stop: () => ipcRenderer.invoke("stop-recording"),
    onChunk: (cb) =>
        ipcRenderer.on("transcript-chunk", (_, t) => cb(t))
});

contextBridge.exposeInMainWorld("modelsAPI", {
    getRegistry: () => ipcRenderer.invoke("models:getRegistry"),
    download: (id) => ipcRenderer.invoke("models:download", id),
    delete: (id) => ipcRenderer.invoke("models:delete", id),
    setActive: (id) => ipcRenderer.invoke("models:setActive", id),
    onProgress: (cb) => ipcRenderer.on("models:downloadProgress", (_, data) => cb(data)),
});

contextBridge.exposeInMainWorld("configAPI", {
    getConfig: () => ipcRenderer.invoke("config:getConfig"),
    setProvider: (service, provider) => ipcRenderer.invoke("config:setProvider", service, provider),
    getProvider: (service) => ipcRenderer.invoke("config:getProvider", service),
    updateSettings: (service, provider, settings) => ipcRenderer.invoke("config:updateSettings", service, provider, settings),
    getApiKeyStatus: () => ipcRenderer.invoke("config:getApiKeyStatus"),
    updateApiKey: (newKey) => ipcRenderer.invoke("config:updateApiKey", newKey),
    getHotkeys: () => ipcRenderer.invoke("config:getHotkeys"),
    updateHotkey: (action, newHotkey) => ipcRenderer.invoke("config:updateHotkey", action, newHotkey),
    onConfigChanged: (cb) => ipcRenderer.on("config:changed", (_, data) => cb(data)),
    onHotkeysChanged: (cb) => ipcRenderer.on("hotkeys:changed", () => cb()),
});

contextBridge.exposeInMainWorld("ollamaAPI", {
    getStatus: () => ipcRenderer.invoke("ollama:getStatus"),
    startMain: () => ipcRenderer.invoke("ollama:startMain"),
    startChat: () => ipcRenderer.invoke("ollama:startChat"),
    startBoth: () => ipcRenderer.invoke("ollama:startBoth"),
    stopMain: () => ipcRenderer.invoke("ollama:stopMain"),
    stopChat: () => ipcRenderer.invoke("ollama:stopChat"),
    stopBoth: () => ipcRenderer.invoke("ollama:stopBoth"),
});

contextBridge.exposeInMainWorld("windowAPI", {
    hide: () => ipcRenderer.invoke("window:hide"),
    quit: () => ipcRenderer.invoke("app:quit"),
    onOpenPanel: (cb) => ipcRenderer.on("open-panel", (_, panel) => cb(panel)),
});

contextBridge.exposeInMainWorld("aiAPI", {
    startRecording: () => ipcRenderer.invoke("ai:startRecording"),
    stopRecording: () => ipcRenderer.invoke("ai:stopRecording"),

    getTranscript: () => ipcRenderer.invoke("ai:getTranscript"),
    getSummary: () => ipcRenderer.invoke("ai:getSummary"),
    getInsights: () => ipcRenderer.invoke("ai:getInsights"),
    getHighlights: () => ipcRenderer.invoke("ai:getHighlights"),

    chat: (msg) => ipcRenderer.invoke("ai:chat", msg),
    abortChat: () => ipcRenderer.invoke("ai:abortChat"),
    getChatHistory: () => ipcRenderer.invoke("ai:getChatHistory"),
    clearChatHistory: () => ipcRenderer.invoke("ai:clearChatHistory"),

    onTranscriptionUpdate: (cb) =>
        ipcRenderer.on("transcription:update", (_, data) => cb(data)),
    onTranscriptionFinal: (cb) =>
        ipcRenderer.on("transcription:final", (_, data) => cb(data)),
    onSummaryUpdate: (cb) =>
        ipcRenderer.on("summary:update", (_, data) => cb(data)),
    onInsightsUpdate: (cb) =>
        ipcRenderer.on("insights:update", (_, data) => cb(data)),
    onHighlightsUpdate: (cb) =>
        ipcRenderer.on("highlights:update", (_, data) => cb(data)),
    onQuestionsUpdate: (cb) =>
        ipcRenderer.on("questions:update", (_, fullText) => cb(fullText)),
});
