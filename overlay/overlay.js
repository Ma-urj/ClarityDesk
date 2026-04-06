// overlay.js - Full Implementation
const recordBtn = document.getElementById("recordBtn");
const btnTranscript = document.getElementById("btnTranscript");
const btnSummary = document.getElementById("btnSummary");
const btnInsights = document.getElementById("btnInsights");
const btnHighlights = document.getElementById("btnHighlights");
const btnChat = document.getElementById("btnChat");
const btnSettings = document.getElementById("btnSettings");
const btnEnd = document.getElementById("btnEnd");
const btnQuit = document.getElementById("btnQuit");
const panelContainer = document.getElementById("panelContainer");

let isRecording = false;
let currentPanel = null;
let liveTranscriptText = ''; // persists across panel open/close

// ------------------------------------------------------------
// RECORDING
// ------------------------------------------------------------
recordBtn.addEventListener("click", async () => {
    isRecording = !isRecording;

    if (isRecording) {
        recordBtn.classList.add("recording");
        liveTranscriptText = '';
        await window.aiAPI.startRecording();
    } else {
        recordBtn.classList.remove("recording");
        await window.aiAPI.stopRecording();
    }
});

// ------------------------------------------------------------
// PANEL BUTTONS
// ------------------------------------------------------------
btnTranscript.addEventListener("click", () => openPanel("transcript"));
btnSummary.addEventListener("click", () => openPanel("summary"));
btnInsights.addEventListener("click", () => openPanel("insights"));
btnHighlights.addEventListener("click", () => openPanel("highlights"));
btnChat.addEventListener("click", () => openPanel("chat"));
btnSettings.addEventListener("click", () => openPanel("settings"));

btnEnd.addEventListener("click", async () => {
    await window.windowAPI.hide();
});

btnQuit.addEventListener("click", async () => {
    const confirmed = confirm("Are you sure you want to quit the application?");
    if (confirmed) {
        await window.windowAPI.quit();
    }
});

// ------------------------------------------------------------
// OPEN PANEL
// ------------------------------------------------------------
async function openPanel(type) {
    console.log('Opening panel:', type);

    if (currentPanel === type) {
        const p = panelContainer.querySelector(".panel");
        if (p) p.classList.remove("show");
        setTimeout(() => (panelContainer.innerHTML = ""), 220);
        currentPanel = null;
        return;
    }

    currentPanel = type;

    try {
        const html = await fetch(`panels/${type}.html`).then(r => r.text());
        console.log('Panel HTML loaded:', type);
        panelContainer.innerHTML = html;

        const panel = panelContainer.querySelector(".panel");
        if (!panel) {
            console.error('Panel element not found after loading HTML');
            return;
        }

        requestAnimationFrame(() => {
            panel.classList.add("show");
        });

        switch (type) {
            case "transcript":
                // Show whatever we have immediately, then refresh from engine
                if (liveTranscriptText) {
                    const body = document.querySelector(".transcript-body");
                    if (body) body.textContent = liveTranscriptText;
                }
                window.aiAPI.getTranscript().then(data => {
                    const text = getTranscriptText(data);
                    if (text) liveTranscriptText = text;
                    renderTranscript(data);
                    setupCopyButton('copyTranscriptBtn', () => liveTranscriptText);
                }).catch(err => console.error('Transcript error:', err));
                break;
            case "summary":
                window.aiAPI.getSummary().then(data => {
                    renderSummary(data);
                    setupCopyButton('copySummaryBtn', () => data?.summary || '');
                }).catch(err => console.error('Summary error:', err));
                break;
            case "insights":
                if (latestInsights) {
                    renderInsights(latestInsights);
                } else {
                    window.aiAPI.getInsights().then(renderInsights).catch(err => console.error('Insights error:', err));
                }
                break;
            case "highlights":
                window.aiAPI.getHighlights().then(renderHighlights).catch(err => console.error('Highlights error:', err));
                break;
            case "chat":
                loadChatPanel();
                break;
            case "settings":
                loadSettingsPanel();
                break;
        }
    } catch (error) {
        console.error('Error opening panel:', type, error);
    }
}

// ------------------------------------------------------------
// COPY FUNCTIONALITY
// ------------------------------------------------------------
function setupCopyButton(buttonId, getTextFn) {
    const btn = document.getElementById(buttonId);
    if (!btn) return;

    btn.addEventListener('click', async () => {
        try {
            const text = getTextFn();
            if (!text || text === "No transcript yet..." || text === "No summary yet...") {
                return;
            }
            await navigator.clipboard.writeText(text);

            // Visual feedback
            btn.textContent = '✓';
            btn.classList.add('copied');

            setTimeout(() => {
                btn.textContent = '📋';
                btn.classList.remove('copied');
            }, 2000);
        } catch (err) {
            console.error('Failed to copy:', err);
            btn.textContent = '✗';
            setTimeout(() => {
                btn.textContent = '📋';
            }, 2000);
        }
    });
}

function getTranscriptText(data) {
    if (data && data.transcript) {
        return data.transcript;
    } else if (data && data.segments && data.segments.length > 0) {
        return data.segments.map(seg => `${seg.speaker || 'Speaker'}: ${seg.text}`).join('\n');
    } else if (typeof data === 'string') {
        return data;
    }
    return '';
}

// ------------------------------------------------------------
// RENDER FUNCTIONS
// ------------------------------------------------------------
let transcriptSegments = [];

function renderTranscript(data) {
    const body = document.querySelector(".transcript-body");
    if (!body) return;

    // Handle v4 format: {transcript: string, segments: array}
    if (data && data.transcript) {
        if (data.segments && data.segments.length > 0) {
            // Render with speaker information
            transcriptSegments = data.segments;
            body.innerHTML = data.segments.map(seg => `
                <div class="transcript-segment">
                    <span class="speaker-label">${seg.speaker || 'Speaker'}:</span>
                    <span class="segment-text">${seg.text}</span>
                </div>
            `).join('');
        } else {
            body.textContent = data.transcript || "No transcript yet...";
        }
    } else if (typeof data === 'string') {
        body.textContent = data || "No transcript yet...";
    } else if (data && data.segments && data.segments.length > 0) {
        // Alternative format with segments only
        transcriptSegments = data.segments;
        body.innerHTML = data.segments.map(seg => `
            <div class="transcript-segment">
                <span class="speaker-label">${seg.speaker || 'Speaker'}:</span>
                <span class="segment-text">${seg.text}</span>
            </div>
        `).join('');
    } else {
        body.textContent = "No transcript yet...";
    }
}

function renderSummary(data) {
    const body = document.querySelector(".summary-body");
    if (!body) return;
    body.textContent = data?.summary || "No summary yet...";
}

function renderInsights(data) {
    const body = document.querySelector(".insights-body");
    if (!body) return;

    // Handle both old format (array) and new format (object with categories)
    const hasCategories = data && (data.followUp || data.inMeeting);

    if (!hasCategories && (!data?.questions || data.questions.length === 0)) {
        body.textContent = "No insights yet...";
        return;
    }

    // New categorized format
    if (hasCategories) {
        const followUpQuestions = data.followUp || [];
        const inMeetingQuestions = data.inMeeting || [];

        if (followUpQuestions.length === 0 && inMeetingQuestions.length === 0) {
            body.textContent = "No insights yet...";
            return;
        }

        // Render with two columns: left = follow-up, right = in-meeting
        body.innerHTML = `
            <div class="insights-column">
                <div class="insights-column-header">Follow-up Questions</div>
                ${followUpQuestions.map(q => `
                    <div class="insight-item follow-up" data-question="${escapeHtml(q)}">${q}</div>
                `).join("") || '<div class="insights-empty">No follow-up questions yet</div>'}
            </div>
            <div class="insights-column">
                <div class="insights-column-header">In-Meeting Prompts</div>
                ${inMeetingQuestions.map(q => `
                    <div class="insight-item in-meeting" data-question="${escapeHtml(q)}">${q}</div>
                `).join("") || '<div class="insights-empty">No in-meeting prompts yet</div>'}
            </div>
        `;

        // Make insights clickable to send to chat
        body.querySelectorAll(".insight-item").forEach((elem) => {
            elem.addEventListener("click", () => {
                const question = elem.getAttribute("data-question");
                openPanel("chat").then(() => {
                    setTimeout(() => {
                        const chatInput = document.getElementById("chatInput");
                        const chatSend = document.getElementById("chatSend");
                        if (chatInput && chatSend) {
                            chatInput.value = question;
                            chatSend.click();
                        }
                    }, 120);
                });
            });
        });
    } else {
        // Legacy format (backwards compatibility)
        const reversed = [...data.questions].reverse();

        body.innerHTML = reversed.map(q => `
            <div class="insight-item">${q}</div>
        `).join("");

        body.querySelectorAll(".insight-item").forEach((elem, index) => {
            elem.addEventListener("click", () => {
                const question = reversed[index];
                openPanel("chat").then(() => {
                    setTimeout(() => {
                        const chatInput = document.getElementById("chatInput");
                        const chatSend = document.getElementById("chatSend");
                        if (chatInput && chatSend) {
                            chatInput.value = question;
                            chatSend.click();
                        }
                    }, 120);
                });
            });
        });
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}


function renderHighlights(data) {
    const body = document.querySelector(".highlights-body");
    if (!body) return;

    if (!data?.highlights || data.highlights.length === 0) {
        body.textContent = "No highlights yet...";
        return;
    }

    body.innerHTML = data.highlights.map(h => `<p class="highlight-item">• ${h}</p>`).join("");

    body.querySelectorAll('.highlight-item').forEach((el) => {
        el.style.cursor = 'pointer';
        el.title = 'Ctrl+Shift+Enter on selected text, or click to send to chat';
        el.addEventListener('click', () => {
            const text = el.textContent.replace(/^•\s*/, '').trim();
            const populate = () => setTimeout(() => {
                const chatInput = document.getElementById('chatInput');
                if (chatInput) {
                    chatInput.value = text;
                    chatInput.focus();
                    chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length);
                }
            }, 120);
            if (currentPanel === 'chat') populate();
            else openPanel('chat').then(populate);
        });
    });
}

// ------------------------------------------------------------
// CHAT PANEL
// ------------------------------------------------------------
let isChatProcessing = false;
let currentBotMsg = null; // Track current bot message element

function loadChatPanel() {
    const input = document.getElementById("chatInput");
    const sendBtn = document.getElementById("chatSend");
    const messagesDiv = document.getElementById("chatMessages");

    if (!input || !sendBtn || !messagesDiv) return;

    // Function to stop ongoing chat request
    async function stopChat() {
        if (!isChatProcessing) return;

        console.log("Stopping chat request...");

        try {
            await window.aiAPI.abortChat();
            if (currentBotMsg) {
                currentBotMsg.textContent = "(Stopped by user)";
                currentBotMsg.style.opacity = "0.5";
            }
        } catch (error) {
            console.error("Error stopping chat:", error);
        }

        // Reset UI
        isChatProcessing = false;
        currentBotMsg = null;
        input.disabled = false;
        sendBtn.textContent = "➤"; // Back to send arrow
        sendBtn.style.opacity = "1";
        input.focus();
    }

    async function sendMessage() {
        const msg = input.value.trim();
        if (!msg) return;

        isChatProcessing = true;
        input.value = "";
        input.disabled = true;

        // Change button to stop square
        sendBtn.textContent = "⬛";
        sendBtn.style.opacity = "1";

        // User message
        const userMsg = document.createElement("div");
        userMsg.className = "msg user";
        userMsg.textContent = msg;
        messagesDiv.appendChild(userMsg);

        // Bot message
        const botMsg = document.createElement("div");
        botMsg.className = "msg bot";
        botMsg.textContent = "Thinking...";
        messagesDiv.appendChild(botMsg);
        currentBotMsg = botMsg;

        messagesDiv.scrollTop = messagesDiv.scrollHeight;

        try {
            const reply = await window.aiAPI.chat(msg);
            // Only update if this is still the current message
            if (currentBotMsg === botMsg) {
                botMsg.textContent = reply || "No response from AI";
                botMsg.style.opacity = "1";
            }
            messagesDiv.scrollTop = messagesDiv.scrollHeight;
        } catch (error) {
            console.error('Chat error:', error);
            // Only update if this is still the current message and not already stopped
            if (currentBotMsg === botMsg) {
                if (error.message === "Request aborted") {
                    // Don't update - already handled by stopChat()
                } else {
                    botMsg.textContent = "Error: " + error.message;
                }
            }
        } finally {
            // Re-enable input
            isChatProcessing = false;
            if (currentBotMsg === botMsg) {
                currentBotMsg = null;
            }
            input.disabled = false;
            sendBtn.textContent = "➤"; // Back to send arrow
            sendBtn.style.opacity = "1";
            input.focus();
        }
    }

    // Single click handler that toggles between send and stop
    sendBtn.addEventListener("click", () => {
        if (isChatProcessing) {
            stopChat();
        } else {
            sendMessage();
        }
    });

    input.addEventListener("keypress", (e) => {
        if (e.key === "Enter" && !isChatProcessing) {
            sendMessage();
        }
    });

    // Load existing chat history when panel opens
    window.aiAPI.getChatHistory().then(history => {
        if (history && history.length > 0) {
            messagesDiv.innerHTML = "";
            history.forEach(msg => {
                const msgDiv = document.createElement("div");
                if (msg.startsWith("User: ")) {
                    msgDiv.className = "msg user";
                    msgDiv.textContent = msg.substring(6); // Remove "User: " prefix
                } else if (msg.startsWith("AI: ")) {
                    msgDiv.className = "msg bot";
                    msgDiv.textContent = msg.substring(4); // Remove "AI: " prefix
                }
                messagesDiv.appendChild(msgDiv);
            });
            messagesDiv.scrollTop = messagesDiv.scrollHeight;
        }
    }).catch(err => console.error('Error loading chat history:', err));
}

// ------------------------------------------------------------
// SETTINGS PANEL
// ------------------------------------------------------------
async function loadSettingsPanel() {
    const whisperProviderSelect = document.getElementById("whisperProvider");
    const chatProviderSelect = document.getElementById("chatProvider");
    const summaryProviderSelect = document.getElementById("summaryProvider");
    const insightsProviderSelect = document.getElementById("insightsProvider");
    const modelSelect = document.getElementById("modelSelect");
    const downloadBtn = document.getElementById("downloadModel");
    const progressDiv = document.getElementById("downloadProgress");
    const localWhisperSettings = document.getElementById("localWhisperSettings");
    const apiKeyInput = document.getElementById("apiKeyInput");
    const saveApiKeyBtn = document.getElementById("saveApiKey");
    const apiKeyStatus = document.getElementById("apiKeyStatus");

    // Ollama model inputs
    const ollamaChatModel = document.getElementById("ollamaChatModel");
    const ollamaSummaryModel = document.getElementById("ollamaSummaryModel");
    const ollamaInsightsModel = document.getElementById("ollamaInsightsModel");

    // Load current configuration
    const config = await window.configAPI.getConfig();

    // Load and display API key status (masked)
    const apiKeyStatusData = await window.configAPI.getApiKeyStatus();
    if (apiKeyInput && apiKeyStatus) {
        if (apiKeyStatusData.exists) {
            apiKeyInput.value = apiKeyStatusData.masked;
            apiKeyStatus.textContent = `✅ API key is set`;
            apiKeyStatus.style.color = '#4CAF50';
        } else {
            apiKeyInput.value = '';
            apiKeyInput.placeholder = 'sk-proj-...';
            apiKeyStatus.textContent = '⚠️ No API key found. Enter your OpenAI API key above.';
            apiKeyStatus.style.color = '#FF9800';
        }

        // Show actual input when user focuses/types
        apiKeyInput.addEventListener('focus', () => {
            if (apiKeyInput.value.startsWith('****')) {
                apiKeyInput.value = '';
            }
        });

        // Save API key
        if (saveApiKeyBtn) {
            saveApiKeyBtn.addEventListener('click', async () => {
                const newKey = apiKeyInput.value.trim();

                if (!newKey || newKey.startsWith('****')) {
                    apiKeyStatus.textContent = '❌ Please enter a valid API key';
                    apiKeyStatus.style.color = '#f44336';
                    return;
                }

                if (!newKey.startsWith('sk-')) {
                    apiKeyStatus.textContent = '❌ Invalid API key format. Should start with "sk-"';
                    apiKeyStatus.style.color = '#f44336';
                    return;
                }

                try {
                    apiKeyStatus.textContent = '⏳ Saving...';
                    apiKeyStatus.style.color = '#2196F3';

                    const result = await window.configAPI.updateApiKey(newKey);

                    if (result.success) {
                        apiKeyStatus.textContent = `✅ API key saved successfully!`;
                        apiKeyStatus.style.color = '#4CAF50';
                        apiKeyInput.value = '****************************';
                    } else {
                        apiKeyStatus.textContent = `❌ Failed to save: ${result.error}`;
                        apiKeyStatus.style.color = '#f44336';
                    }
                } catch (error) {
                    apiKeyStatus.textContent = `❌ Error: ${error.message}`;
                    apiKeyStatus.style.color = '#f44336';
                }
            });
        }
    }

    // Load and setup hotkey inputs
    const hotkeys = await window.configAPI.getHotkeys();
    const hotkeyActions = ['toggleWindow', 'transcript', 'summary', 'insights', 'highlights', 'chat', 'settings'];

    hotkeyActions.forEach(action => {
        const input = document.getElementById(`hotkey-${action}`);
        if (input && hotkeys[action]) {
            input.value = hotkeys[action];

            let recordingKeys = [];
            let isRecording = false;

            input.addEventListener('click', () => {
                if (isRecording) return;

                isRecording = true;
                recordingKeys = [];
                input.classList.add('recording');
                input.value = 'Press keys...';
            });

            input.addEventListener('keydown', async (e) => {
                if (!isRecording) return;

                e.preventDefault();
                e.stopPropagation();

                if (e.key === 'Escape') {
                    // Cancel recording
                    input.classList.remove('recording');
                    input.value = hotkeys[action];
                    isRecording = false;
                    recordingKeys = [];
                    return;
                }

                // Build hotkey string
                const keys = [];
                if (e.ctrlKey) keys.push('Ctrl');
                if (e.shiftKey) keys.push('Shift');
                if (e.altKey) keys.push('Alt');
                if (e.metaKey) keys.push('Meta');

                // Add the actual key if it's not a modifier
                if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
                    keys.push(e.key.toUpperCase());
                }

                if (keys.length > 0) {
                    const newHotkey = keys.join('+');
                    input.value = newHotkey;

                    // Save after a short delay (in case user wants to add more modifiers)
                    setTimeout(async () => {
                        if (isRecording) {
                            input.classList.remove('recording');
                            isRecording = false;

                            try {
                                const result = await window.configAPI.updateHotkey(action, newHotkey);
                                if (result.success) {
                                    hotkeys[action] = newHotkey;
                                    console.log(`✅ Hotkey for ${action} updated to ${newHotkey}`);
                                } else {
                                    input.value = hotkeys[action];
                                    console.error('Failed to update hotkey:', result.error);
                                }
                            } catch (error) {
                                input.value = hotkeys[action];
                                console.error('Error updating hotkey:', error);
                            }
                        }
                    }, 500);
                }
            });

            input.addEventListener('blur', () => {
                if (isRecording) {
                    input.classList.remove('recording');
                    input.value = hotkeys[action];
                    isRecording = false;
                    recordingKeys = [];
                }
            });
        }
    });

    // Set provider dropdowns
    if (whisperProviderSelect) {
        whisperProviderSelect.value = config.whisper.provider;

        whisperProviderSelect.addEventListener("change", async () => {
            const provider = whisperProviderSelect.value;
            await window.configAPI.setProvider("whisper", provider);

            if (localWhisperSettings) {
                localWhisperSettings.style.display = provider === 'ollama' ? 'block' : 'none';
            }
        });
    }

    if (chatProviderSelect) {
        chatProviderSelect.value = config.chat.provider;

        chatProviderSelect.addEventListener("change", async () => {
            await window.configAPI.setProvider("chat", chatProviderSelect.value);
        });
    }

    if (summaryProviderSelect) {
        summaryProviderSelect.value = config.summary.provider;

        summaryProviderSelect.addEventListener("change", async () => {
            await window.configAPI.setProvider("summary", summaryProviderSelect.value);
        });
    }

    if (insightsProviderSelect) {
        insightsProviderSelect.value = config.insights.provider;

        insightsProviderSelect.addEventListener("change", async () => {
            await window.configAPI.setProvider("insights", insightsProviderSelect.value);
        });
    }

    if (localWhisperSettings) {
        localWhisperSettings.style.display = config.whisper.provider === 'ollama' ? 'block' : 'none';
    }

    // Ollama Instance Management
    const updateOllamaStatus = async () => {
        const mainStatus = document.getElementById("mainStatus");
        const chatStatus = document.getElementById("chatStatus");
        const startMainBtn = document.getElementById("startMain");
        const stopMainBtn = document.getElementById("stopMain");
        const startChatBtn = document.getElementById("startChat");
        const stopChatBtn = document.getElementById("stopChat");

        if (!mainStatus || !chatStatus) return;

        try {
            const status = await window.ollamaAPI.getStatus();

            // Update main instance status
            if (status.main.running) {
                mainStatus.textContent = status.main.managed ? 'Running (App-Managed)' : 'Running (External)';
                mainStatus.className = 'status-badge running';
            } else {
                mainStatus.textContent = 'Stopped';
                mainStatus.className = 'status-badge stopped';
            }

            // Update chat instance status
            if (status.chat.running) {
                chatStatus.textContent = status.chat.managed ? 'Running (App-Managed)' : 'Running (External)';
                chatStatus.className = 'status-badge running';
            } else {
                chatStatus.textContent = 'Stopped';
                chatStatus.className = 'status-badge stopped';
            }

            // Enable/disable stop buttons based on managed status
            // Main (11434): Only allow stopping if managed by app
            if (stopMainBtn) {
                stopMainBtn.disabled = status.main.running && !status.main.managed;
                stopMainBtn.title = status.main.running && !status.main.managed
                    ? 'Cannot stop externally managed instance'
                    : '';
            }

            // Chat (11435): Always allow stopping regardless of who started it
            if (stopChatBtn) {
                stopChatBtn.disabled = false;
                stopChatBtn.title = '';
            }
        } catch (error) {
            console.error('Failed to get Ollama status:', error);
            mainStatus.textContent = 'Error';
            mainStatus.className = 'status-badge stopped';
            chatStatus.textContent = 'Error';
            chatStatus.className = 'status-badge stopped';
        }
    };

    // Initial status check
    updateOllamaStatus();

    // Ollama control buttons
    const startMainBtn = document.getElementById("startMain");
    const stopMainBtn = document.getElementById("stopMain");
    const startChatBtn = document.getElementById("startChat");
    const stopChatBtn = document.getElementById("stopChat");
    const startBothBtn = document.getElementById("startBoth");
    const stopBothBtn = document.getElementById("stopBoth");
    const refreshStatusBtn = document.getElementById("refreshStatus");

    if (startMainBtn) {
        startMainBtn.addEventListener("click", async () => {
            startMainBtn.disabled = true;
            startMainBtn.textContent = 'Starting...';
            const result = await window.ollamaAPI.startMain();
            alert(result.message || (result.success ? 'Started successfully' : `Error: ${result.error}`));
            startMainBtn.disabled = false;
            startMainBtn.textContent = 'Start';
            updateOllamaStatus();
        });
    }

    if (stopMainBtn) {
        stopMainBtn.addEventListener("click", async () => {
            stopMainBtn.disabled = true;
            stopMainBtn.textContent = 'Stopping...';
            const result = await window.ollamaAPI.stopMain();
            alert(result.message || (result.success ? 'Stopped successfully' : `Error: ${result.error}`));
            stopMainBtn.disabled = false;
            stopMainBtn.textContent = 'Stop';
            updateOllamaStatus();
        });
    }

    if (startChatBtn) {
        startChatBtn.addEventListener("click", async () => {
            startChatBtn.disabled = true;
            startChatBtn.textContent = 'Starting...';
            const result = await window.ollamaAPI.startChat();
            alert(result.message || (result.success ? 'Started successfully' : `Error: ${result.error}`));
            startChatBtn.disabled = false;
            startChatBtn.textContent = 'Start';
            updateOllamaStatus();
        });
    }

    if (stopChatBtn) {
        stopChatBtn.addEventListener("click", async () => {
            stopChatBtn.disabled = true;
            stopChatBtn.textContent = 'Stopping...';
            const result = await window.ollamaAPI.stopChat();
            alert(result.message || (result.success ? 'Stopped successfully' : `Error: ${result.error}`));
            stopChatBtn.disabled = false;
            stopChatBtn.textContent = 'Stop';
            updateOllamaStatus();
        });
    }

    if (startBothBtn) {
        startBothBtn.addEventListener("click", async () => {
            startBothBtn.disabled = true;
            startBothBtn.textContent = 'Starting both...';
            const result = await window.ollamaAPI.startBoth();
            alert(result.message || (result.success ? 'Started both successfully' : `Error: ${result.error}`));
            startBothBtn.disabled = false;
            startBothBtn.textContent = 'Start Both Instances';
            updateOllamaStatus();
        });
    }

    if (stopBothBtn) {
        stopBothBtn.addEventListener("click", async () => {
            stopBothBtn.disabled = true;
            stopBothBtn.textContent = 'Stopping both...';
            const result = await window.ollamaAPI.stopBoth();
            alert(result.message || (result.success ? 'Stopped both successfully' : `Error: ${result.error}`));
            stopBothBtn.disabled = false;
            stopBothBtn.textContent = 'Stop Both Instances';
            updateOllamaStatus();
        });
    }

    if (refreshStatusBtn) {
        refreshStatusBtn.addEventListener("click", async () => {
            refreshStatusBtn.textContent = 'Refreshing...';
            await updateOllamaStatus();
            setTimeout(() => {
                refreshStatusBtn.textContent = 'Refresh Status';
            }, 1000);
        });
    }

    // Ollama Model Configuration
    if (ollamaChatModel) {
        ollamaChatModel.value = config.chat.settings.model || 'llama3.1:8b';

        ollamaChatModel.addEventListener('blur', async () => {
            const model = ollamaChatModel.value.trim();
            if (model) {
                await window.configAPI.updateSettings('chat', 'ollama', { model });
                console.log(`✅ Chat Ollama model updated to: ${model}`);
            }
        });
    }

    if (ollamaSummaryModel) {
        ollamaSummaryModel.value = config.summary.settings.model || 'llama3.1:8b';

        ollamaSummaryModel.addEventListener('blur', async () => {
            const model = ollamaSummaryModel.value.trim();
            if (model) {
                await window.configAPI.updateSettings('summary', 'ollama', { model });
                console.log(`✅ Summary Ollama model updated to: ${model}`);
            }
        });
    }

    if (ollamaInsightsModel) {
        ollamaInsightsModel.value = config.insights.settings.model || 'llama3.1:8b';

        ollamaInsightsModel.addEventListener('blur', async () => {
            const model = ollamaInsightsModel.value.trim();
            if (model) {
                await window.configAPI.updateSettings('insights', 'ollama', { model });
                console.log(`✅ Insights Ollama model updated to: ${model}`);
            }
        });
    }

    // Load model registry for local whisper
    if (modelSelect) {
        window.modelsAPI.getRegistry().then(registry => {
            const models = [
                { id: "tiny.en", name: "Tiny (39 MB)" },
                { id: "base.en", name: "Base (74 MB)" },
                { id: "small.en", name: "Small (244 MB)" },
                { id: "medium.en", name: "Medium (769 MB)" },
                { id: "large-v3", name: "Large-v3 (3.1 GB)" }
            ];

            modelSelect.innerHTML = models.map(m =>
                `<option value="${m.id}" ${registry.activeModel === m.id ? 'selected' : ''}>${m.name}</option>`
            ).join("");
        });

        modelSelect.addEventListener("change", () => {
            window.modelsAPI.setActive(modelSelect.value);
        });
    }

    if (downloadBtn && progressDiv) {
        downloadBtn.addEventListener("click", async () => {
            const modelId = modelSelect.value;
            progressDiv.textContent = "Downloading...";

            window.modelsAPI.onProgress((data) => {
                if (data.model === modelId) {
                    progressDiv.textContent = `Downloading: ${data.percent}%`;
                }
            });

            try {
                await window.modelsAPI.download(modelId);
                progressDiv.textContent = "Download complete!";
            } catch (err) {
                progressDiv.textContent = "Download failed: " + err;
            }
        });
    }
}

// ------------------------------------------------------------
// REAL-TIME UPDATES
// ------------------------------------------------------------
window.aiAPI.onTranscriptionUpdate((data) => {
    // Always keep a local copy so the panel shows current text whenever opened
    if (data.text) {
        liveTranscriptText = liveTranscriptText
            ? liveTranscriptText + ' ' + data.text
            : data.text;
    }
    if (currentPanel === "transcript") {
        const body = document.querySelector(".transcript-body");
        if (body) {
            body.textContent = liveTranscriptText;
            body.scrollTop = body.scrollHeight;
        }
    }
});

window.aiAPI.onTranscriptionFinal((data) => {
    // Persist final transcript text so it survives panel switches
    const text = getTranscriptText(data);
    if (text) liveTranscriptText = text;
    if (currentPanel === "transcript") {
        renderTranscript(data);
        setupCopyButton('copyTranscriptBtn', () => text);
    }
});

window.aiAPI.onSummaryUpdate((data) => {
    if (currentPanel === "summary") {
        renderSummary(data);
        setupCopyButton('copySummaryBtn', () => data?.summary || '');
    }
});

let latestInsights = null;

window.aiAPI.onInsightsUpdate((data) => {
    console.log("Insights update received:", data);

    // Always store the latest data
    latestInsights = data;

    // Only render immediately if panel is open
    if (currentPanel === "insights") {
        renderInsights(data);
    }
});

window.aiAPI.onHighlightsUpdate((data) => {
    if (currentPanel === "highlights") {
        renderHighlights(data);
    }
});

// ------------------------------------------------------------
// LIVE QUESTIONS PANEL
// ------------------------------------------------------------
const seenQuestions = new Set();

function extractQuestions(text) {
    if (!text) return [];
    // Insert sentence boundary at lowercase→uppercase joins (Whisper concatenation artefact)
    const normalized = text.replace(/([a-z,])([A-Z])/g, '$1. $2');
    // Split on sentence-ending punctuation
    const sentences = normalized.split(/(?<=[.!?])\s+|(?<=[.!?])$/);
    return sentences
        .map(s => s.trim().replace(/^[-–,;:\s]+/, ''))
        .filter(s => s.endsWith('?') && s.split(/\s+/).length >= 3);
}

function renderQuestions(newText) {
    const list = document.getElementById('questionsList');
    if (!list) return;

    // Only scan the latest utterance, not the full transcript every time
    const questions = extractQuestions(newText);
    const newOnes = questions.filter(q => !seenQuestions.has(q.toLowerCase()));
    if (newOnes.length === 0) return;

    // Remove placeholder if present
    const placeholder = list.querySelector('.q-placeholder');
    if (placeholder) placeholder.remove();

    newOnes.forEach(q => {
        seenQuestions.add(q.toLowerCase());

        const btn = document.createElement('button');
        btn.className = 'q-btn';
        btn.textContent = q;
        btn.addEventListener('click', () => {
            const sendQuestion = () => {
                setTimeout(() => {
                    const chatInput = document.getElementById('chatInput');
                    const chatSend = document.getElementById('chatSend');
                    if (chatInput && chatSend) {
                        chatInput.value = q;
                        chatSend.click();
                    }
                }, 120);
            };
            // If chat is already open, don't toggle it closed — just send directly
            if (currentPanel === 'chat') {
                sendQuestion();
            } else {
                openPanel('chat').then(sendQuestion);
            }
        });

        // Newest questions at top
        list.insertBefore(btn, list.firstChild);
    });
}

window.aiAPI.onQuestionsUpdate((fullText) => {
    renderQuestions(fullText);
});

// ------------------------------------------------------------
// TRANSCRIPT SELECTION → CHAT  (Ctrl+Shift+Enter)
// ------------------------------------------------------------
document.addEventListener('keydown', async (e) => {
    if (!(e.ctrlKey && e.shiftKey && e.key === 'Enter')) return;

    const selected = window.getSelection()?.toString().trim();
    if (!selected) return;

    e.preventDefault();

    const populateChat = () => {
        setTimeout(() => {
            const chatInput = document.getElementById('chatInput');
            if (chatInput) {
                chatInput.value = selected;
                chatInput.focus();
                // Move cursor to end
                chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length);
            }
        }, 120);
    };

    if (currentPanel === 'chat') {
        populateChat();
    } else {
        openPanel('chat').then(populateChat);
    }
});

// ------------------------------------------------------------
// KEYBOARD SHORTCUTS
// ------------------------------------------------------------
// Listen for panel open requests from keyboard shortcuts
window.windowAPI.onOpenPanel((panel) => {
    openPanel(panel);
});
