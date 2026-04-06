# ClarityDesk — Real-Time AI Meeting Copilot

A real-time AI system that transcribes, analyzes, and augments live meetings using both local and cloud inference — running as a transparent desktop overlay over any application.

---

## Demo

![ClarityDesk Demo](GifClarity.gif)

> ⚡ Runs entirely locally or with cloud AI — switch per feature without restarting
---

## Table of Contents

1. [Overview](#1-overview)
2. [Feature Set](#2-feature-set)
3. [Setup & Running](#3-setup-running)
4. [Building the Installer](#4-building-the-installer)
5. [Troubleshooting](#5-troubleshooting)
6. [Architecture](#6-architecture)
7. [Directory Structure](#7-directory-structure)
8. [Tech Stack](#8-tech-stack)
9. [AI Providers & Models](#9-ai-providers-models)
10. [Engine Modules](#10-engine-modules)
11. [IPC Channel Reference](#11-ipc-channel-reference)
12. [Keyboard Shortcuts](#12-keyboard-shortcuts)
13. [Configuration](#13-configuration)
14. [UI Layout](#14-ui-layout)
15. [Data & Execution Flows](#15-data-execution-flows)
16. [Prerequisites](#16-prerequisites)
17. [Security & Privacy](#17-security-privacy)

---

## 1. Overview

ClarityDesk is a real-time AI inference system built as an Electron desktop overlay that floats as a transparent, always-on-top overlay at the center of the primary display. It captures system microphone audio in real-time, transcribes speech using Whisper (local binary or OpenAI API), and feeds the live transcript into four parallel, independently configurable AI engines:

- **Summary** — rolling and final meeting summary
- **Insights** — categorized follow-up and in-meeting questions, refreshed every 3 seconds
- **Highlights** — key moments extracted from the full transcript at recording stop
- **Chat** — conversational AI with full history, isolated to a dedicated Ollama port

Every AI service independently switches between **OpenAI** (cloud) and **Ollama** (local) via the Settings panel with no restart required.

---

## 2. Feature Set
ClarityDesk operates as a real-time streaming pipeline rather than a post-processing tool.

| Feature | Description |
| --- | --- |
| **Live Transcription** | 5-second audio chunks with 0.5s overlap, context-aware for cross-chunk continuity |
| **Speaker Detection** | Energy + zero-crossing rate heuristic to identify speaker changes |
| **Rolling Summary (real-time incremental updates)** | Summary updates in real-time as transcript grows |
| **Final Summary** | Structured summary (decisions, action items, risks) generated on recording stop |
| **Insights — Follow-Up** | Post-meeting reflection questions (blue left border, left column) |
| **Insights — In-Meeting (live intervention prompts)** | Active prompts to raise during the call right now (orange left border, right column) |
| **Highlights** | Bullet-point list of key moments extracted from the full transcript |
| **Chat (context-aware conversational AI with persistent memory)** | Full-history conversational AI, isolated to its own Ollama instance (port 11435) |
| **Click-to-Chat** | Click any insight card to auto-populate it as a chat prompt |
| **Provider Switching** | OpenAI ↔ Ollama switchable per service with no restart |
| **Model Management** | Download/delete/activate Whisper.cpp GGML models from within the app |
| **Hotkey Config** | All keyboard shortcuts configurable and persisted |
| **Screen-Share Privacy** | Overlay hidden from screen recorders by default (`setContentProtection`) |
| **Ollama Lifecycle** | Start/stop both Ollama instances directly from Settings panel |

Unlike traditional tools, ClarityDesk performs all analysis during the meeting, not after — enabling real-time decision support and interaction.
---

## 3. Setup & Running

### 1. Install dependencies

```bash
npm install
```
Native modules (`naudiodon`) are rebuilt for the Electron runtime automatically via the `postinstall` script.

### 2. Configure API key

Create `.env` in the project root:

```env
OPENAI_API_KEY=sk-proj-your-key-here
```
Or set it later via the Settings panel inside the app.

### 3. (Optional) Start Ollama instances

If using local Ollama inference, start both instances before launching, or use Settings → Ollama section to start them from within the app:

```bash
# Terminal 1 — Main instance (port 11434)
ollama serve

# Terminal 2 — Chat instance (port 11435)
set OLLAMA_HOST=127.0.0.1:11435
ollama serve
```
### 4. Run

```bash
npm start
```
The overlay appears centered on the primary display. Press **`Ctrl+Shift+H`** to toggle its visibility.

### 5. First-time setup

1. Open Settings panel (`Ctrl+6`)
2. Set your OpenAI API key **or** configure Ollama providers
3. If using local Whisper: click **Download Model** and select a model size
4. Click Record to start

### Allow-recording mode (show overlay in screen shares)

By default the overlay is hidden from all screen recorders (`setContentProtection(true)`). To make it visible in OBS, Zoom, Teams, etc.:

```bash
npm start -- --allow-recording
```
---

## 4. Building the Installer

### One-step Windows NSIS installer (recommended)

```bash
npm run dist
# Output: dist/ClarityDesk Setup 1.0.0.exe
```
The NSIS installer provides:

- Choose installation directory
- Desktop and Start Menu shortcuts (`shortcutName: "ClarityDesk"`)
- Per-machine installation (`perMachine: true`)
- Uninstaller that cleans up app data (`deleteAppDataOnUninstall: true`)
- Custom `build/installer.nsh` (Ollama detection + auto-install logic)

### Unpacked directory only (no installer)

```bash
npm run dist:dir
# Output: dist/win-unpacked/ClarityDesk.exe
```
### Rebuild native modules only

```bash
npm run rebuild
# or: npx @electron/rebuild
```
Required after upgrading Electron, or if `postinstall` didn't run after `npm install`.

---

## 5. Troubleshooting

### `NODE_MODULE_VERSION mismatch` / naudiodon error

Native modules must be compiled for Electron's specific Node.js ABI version.

```bash
npm run rebuild
```
### `Cannot find whisper/main.exe`

The `whisper/` folder with `main.exe`, `whisper.dll`, and `SDL2.dll` must exist in the project root. These are included in the repo — do not delete them.

### `Ollama connection failed` (port 11434 or 11435)

1. Verify Ollama is installed: <https://ollama.com>
2. Check it's running: `ollama list`
3. For port 11435, ensure a second instance is running with `OLLAMA_HOST=127.0.0.1:11435`
4. Use Settings → Ollama → **Start Both** to let the app manage both instances

### No audio / external mic not detected

1. Check Windows microphone permissions (Settings → Privacy → Microphone)
2. Set your microphone as the Windows default input device
3. naudiodon uses the system default — change this in Windows Sound Settings
4. Test the mic in Windows Sound Settings before launching

### Need laptop/system audio (what you hear, not what you say)

ClarityDesk captures an *input* device. To transcribe audio playing from your speakers, enable a loopback input (e.g. **Stereo Mix** or a WASAPI **(loopback)** device), then:

1. Set `CLARITYDESK_AUDIO_SOURCE=system`
2. Set `CLARITYDESK_AUDIO_DEBUG_DEVICES=1` and start recording once to see device IDs
3. Set `CLARITYDESK_AUDIO_DEVICE_ID=<id>` to the Stereo Mix/loopback device

If you don't see Stereo Mix, enable it in Sound settings (Recording tab → right-click → Show Disabled Devices) or install a virtual loopback device (e.g. VB-Audio Virtual Cable).

### Recording crashes when starting transcription

If the app crashes when you click Record, it's usually an audio driver/PortAudio device-selection issue.

1. Set `CLARITYDESK_AUDIO_DEBUG_DEVICES=1` and start recording once to print available input devices + IDs to the console
2. Set `CLARITYDESK_AUDIO_DEVICE_ID=<id>` to force a specific input device
3. (Optional) Set `CLARITYDESK_AUDIO_INPUT_SAMPLE_RATE=48000` (or your device's native sample rate)

### AI features return empty / slow responses

- **OpenAI:** Verify your API key is set and has credits
- **Ollama:** Ensure the required models are pulled (`ollama list`)
- **Ollama insights/summary:** Check port 11434 is running
- **Ollama chat:** Check port 11435 is running (separate instance required)

---

## 6. Architecture
ClarityDesk is designed as a multi-engine, real-time AI pipeline with strict separation between inference workloads.

```text
+--------------------------------------------------------------+
|                Electron Main Process (main.js)               |
|                                                              |
|  +--------------+  +--------------+  +------------------+   |
|  | whisperEngine|  | summaryEngine|  |  insightsEngine  |   |
|  |  (audio.js)  |  | rolling +    |  |  rolling every   |   |
|  |  5s chunks   |  |   final      |  |  3s + final      |   |
|  +------+-------+  +------+-------+  +--------+---------+   |
|         |                 |                   |              |
|  +------v-------+  +------v-------+  +--------v---------+   |
|  |highlightsEngi|  |  chatEngine  |  |  configManager   |   |
|  |  (on stop)   |  | (port 11435) |  |  modelManager    |   |
|  +--------------+  +--------------+  |  ollamaManager   |   |
|                                      +------------------+   |
|                                                              |
|  ipcMain.handle() / webContents.send()                       |
+----------------------------+---------------------------------+
                             | contextBridge (preload.js)
+----------------------------v---------------------------------+
|                      Renderer Processes                      |
|  +----------------------------+  +------------------------+  |
|  |  overlay/overlay.html      |  | dashboard/dashboard    |  |
|  |  620px x full-height       |  | .html  1200x800        |  |
|  |  frameless, transparent    |  | Welcome + model mgmt   |  |
|  |  always-on-top             |  +------------------------+  |
|  |  Panels (dynamic load):    |                              |
|  |  - transcript.html         |                              |
|  |  - summary.html            |                              |
|  |  - insights.html           |                              |
|  |  - highlights.html         |                              |
|  |  - chat.html               |                              |
|  |  - settings.html           |                              |
|  +----------------------------+                              |
+--------------------------------------------------------------+
         |                                    |
         v                                    v
+------------------+                +------------------+
|  Ollama :11434   |                |  Ollama :11435   |
|  (Main)          |                |  (Chat only)     |
|  summary         |                |  chatEngine      |
|  insights        |                |                  |
|  highlights      |                |                  |
|  embeddings      |                |                  |
+------------------+                +------------------+
         |
         v
+------------------+
|   OpenAI API     |
|   whisper-1      |
|   gpt-4o-mini    |
+------------------+
         |
         v
+------------------+
|  whisper/main.exe|
|  Whisper.cpp     |
|  (local GGML)    |
+------------------+
```

**Two Ollama instances** prevent chat from being blocked by CPU-intensive transcription/summary/insights processing. Port `11434` handles all analysis; port `11435` is dedicated exclusively to the chat engine.

---

## 7. Directory Structure

```text
v5/
+-- main.js                     Electron main process
|                               Windows, IPC handlers, recording state machine
+-- preload.js                  contextBridge: safe API exposure to renderer
+-- package.json                npm dependencies and scripts
+-- electron-builder.json       NSIS Windows installer config
+-- .env                        OPENAI_API_KEY (not committed to git)
+-- crash.log                   Runtime error log
|
+-- engine/                     Backend logic (Node.js CommonJS, runs in main process)
|   +-- config.json             Persisted runtime config (providers, hotkeys, model names)
|   +-- models.json             Active model selection + download state registry
|   +-- configManager.js        Config CRUD, provider switching, API key, hotkey management
|   +-- modelManager.js         Whisper GGML model download (HuggingFace), delete, activate
|   +-- ollamaManager.js        Start/stop/health-check for both Ollama instances
|   +-- audio.js                naudiodon PortAudio microphone capture
|   +-- whisper.js              Chunk-based transcription engine (EventEmitter)
|   |
|   +-- ai/
|       +-- ollamaClient.js         HTTP client -> Ollama :11434 (streaming, embeddings, abort)
|       +-- chatOllamaClient.js     HTTP client -> Ollama :11435 (chat-dedicated + healthCheck)
|       +-- openAIClient.js         OpenAI SDK wrapper (chat completion + transcription)
|       +-- openAIWhisperClient.js  OpenAI Whisper API (speech-to-text)
|       +-- summaryEngine.js        Rolling + final meeting summary
|       +-- insightEngine.js        Categorized insights with state-machine parser
|       +-- highlightsEngine.js     Key moments extraction
|       +-- chatEngine.js           Multi-provider conversational AI with history
|       +-- embedEngine.js          nomic-embed-text embeddings + cosine similarity search
|       +-- requestQueue.js         Optional request queueing
|
+-- overlay/                    Floating toolbar renderer process
|   +-- overlay.html            Toolbar: 8 action buttons + panel container
|   +-- overlay.css             Glassmorphic design system (CSS variables, backdrop-filter)
|   +-- overlay.js              Panel routing, real-time render, settings UI
|   +-- panels/                 Panel HTML fragments, dynamically loaded
|       +-- transcript.html     Live transcript view
|       +-- summary.html        Summary display
|       +-- insights.html       Two-column insights container
|       +-- highlights.html     Bullet-point highlights list
|       +-- chat.html           Chat interface with streaming + abort
|       +-- settings.html       Provider selectors, model manager, API key, hotkeys
|
+-- dashboard/                  Main welcome window renderer process
|   +-- dashboard.html          Welcome screen + feature grid + model section
|   +-- dashboard.css           Dashboard styling
|   +-- dashboard.js            Model list rendering
|
+-- whisper/                    Bundled Whisper.cpp runtime (Windows x64, pre-compiled)
|   +-- main.exe                Whisper.cpp CLI executable
|   +-- whisper.dll             Whisper shared library
|   +-- SDL2.dll                Audio I/O library
|
+-- models/                     Downloaded Whisper GGML models (auto-created at runtime)
|   +-- ggml-base.en.bin        74 MB -- default fallback
|   +-- ggml-small.en.bin       244 MB
|
+-- build/                      Installer resources for electron-builder
|   +-- icon.ico
|   +-- installer.nsh           NSIS custom script (Ollama detection)
|   +-- license.txt
|
+-- dist/                       Build output (created by npm run dist)
    +-- ClarityDesk Setup 1.0.0.exe
```
---

## 8. Tech Stack

| Layer | Technology | Version |
| --- | --- | --- |
| Desktop shell | Electron | 28.0.0 |
| Audio capture | naudiodon (PortAudio wrapper) | 2.3.6 |
| Local STT | Whisper.cpp | bundled binary |
| Cloud STT | OpenAI Whisper API | `whisper-1` |
| Local LLM | Ollama | external process |
| Cloud LLM | OpenAI Chat API | `gpt-4o-mini` |
| Embeddings | nomic-embed-text via Ollama | — |
| HTTP | node-fetch | 3.3.2 |
| OpenAI SDK | openai | 6.9.1 |
| Global shortcuts | Electron globalShortcut | built-in |
| Window shortcuts | electron-localshortcut | 3.2.1 |
| UUIDs | uuid | 9.0.1 |
| WebSocket | ws | 8.14.2 |
| Environment | dotenv | 17.2.3 |
| Installer | electron-builder + NSIS | 26.0.12 |
| Native rebuild | @electron/rebuild | 4.0.1 |
| UI language | HTML5 + CSS3 + Vanilla JS ES6+ | — |

No frontend framework (React/Vue/etc.), no module bundler (webpack/vite), no TypeScript. Pure CommonJS in main process; ES6 modules in renderer.

---

## 9. AI Providers & Models

Every service independently selects its provider. All default to `openai` in `engine/config.json`:

| Service | OpenAI Model | Ollama Model | Notes |
| --- | --- | --- | --- |
| `whisper` | `whisper-1` | Whisper.cpp GGML binary | Cloud vs local STT |
| `chat` | `gpt-4o-mini` | `llama3.1:8b` (port 11435) | Isolated port |
| `insights` | `gpt-4o-mini` | `llama3.1:8b` (port 11434) | |
| `summary` | `gpt-4o-mini` | `llama3.1:8b` (port 11434) | |

OpenAI text generation settings: `temperature: 0.7`, `maxTokens: 2000`. Whisper: `temperature: 0`, `responseFormat: "text"`.

### Whisper.cpp Local Models

Downloaded automatically from HuggingFace (`ggerganov/whisper.cpp`):

| Model ID | File | Size | Use Case |
| --- | --- | --- | --- |
| `tiny.en` | ggml-tiny.en.bin | 39 MB | Fastest, lowest accuracy |
| `base.en` | ggml-base.en.bin | 74 MB | Default fallback |
| `small.en` | ggml-small.en.bin | 244 MB | Best speed/accuracy balance |
| `medium.en` | ggml-medium.en.bin | 769 MB | Higher accuracy |
| `large-v3` | ggml-large-v3.bin | 3.1 GB | Highest accuracy, slowest |

### Whisper.cpp Invocation Parameters

```bash
whisper/main.exe \
  -m <modelPath>          # GGML model file
  -f <audioPath>          # Temporary WAV file (16kHz, 16-bit mono)
  -t 2                    # 2 threads
  -l en                   # Language: English
  --no-timestamps         # Clean plain-text output
  -bs 5                   # Beam search size
  -bo 5                   # Best-of candidates
  -mc -1                  # No max context limit
  --entropy-thold 2.4
  --logprob-thold -1.0
  [--prompt <context>]    # Last 150 words of transcript for continuity
```
---

## 10. Engine Modules
The system is decomposed into modular engines, each responsible for a specific stage of the real-time AI pipeline.

### `engine/audio.js`

PortAudio microphone input via naudiodon.

```js
startAudio(callback)  // Open PortAudio input stream; calls callback(Buffer) per frame
stopAudio()           // Graceful shutdown
```
Device selection prefers hardware devices over Sound Mapper to avoid known driver crashes.

---

### `engine/whisper.js`

Node.js `EventEmitter` wrapping the transcription pipeline.

**Key configuration:**

- **Chunk duration:** 5 seconds
- **Overlap:** 0.5 seconds (prevents cutting words at chunk boundaries)
- **Context prompt:** Last 150 words passed as `--prompt` for cross-chunk continuity

| Method | Description |
| --- | --- |
| `startRecording()` | Starts audio capture, resets transcript state |
| `stopRecording()` | Processes final audio buffer, emits `"final"` |
| `getTranscript()` | Returns `{ transcript, segments, speakerCount }` |

**Events:**

| Event | Payload | Trigger |
| --- | --- | --- |
| `"update"` | `{ text, fullText, speaker, speakerChanged, isPartial }` | Every 5-second chunk completes |
| `"final"` | `{ text, segments, speakerCount }` | Recording stopped, final chunk processed |

**Speaker detection:** Heuristic using audio frame energy level and zero-crossing rate to detect speaker transitions. Labels segments as Speaker 1, Speaker 2, etc.

---

### `engine/configManager.js`

Singleton config store backed by `engine/config.json`. Emits change events that `main.js` broadcasts to all renderer windows.

| Method | Description |
| --- | --- |
| `getProvider(service)` | Returns `'openai'` or `'ollama'` for a given service |
| `setProvider(service, provider)` | Persists change, emits `'config-changed'` |
| `getSettings(service, provider)` | Model name, temperature, maxTokens for a combination |
| `updateSettings(service, provider, patch)` | Deep-merges and persists |
| `getHotkeys()` | Current hotkey map |
| `updateHotkey(action, newKey)` | Validates, persists; caller must re-register shortcuts |
| `updateApiKey(key)` | Writes new key to `.env` file in-place |
| `getApiKeyStatus()` | Returns `{ isSet: boolean, preview: 'sk-...xxxx' }` |

**Events emitted:** `'config-changed'` (full config payload), `'hotkeys-changed'`

---

### `engine/modelManager.js`

Whisper GGML model lifecycle. State backed by `engine/models.json`.

| Method | Description |
| --- | --- |
| `downloadModel(id)` | Downloads from HuggingFace, follows redirects, emits `'progress'` events |
| `deleteModel(id)` | Removes file from disk; falls back active model to `base.en` if active deleted |
| `setActiveModel(id)` | Updates registry; validates the file exists on disk |
| `getActiveModelPath()` | Returns absolute path to the active `.bin` file |
| `getRegistry()` | Full model state `{ activeModel, available: { [id]: boolean } }` |

**Progress event payload:** `{ modelId, downloaded, total, percent }`

---

### `engine/ollamaManager.js`

Controls two independent Ollama server processes.

| Port | Role | Consumers |
| --- | --- | --- |
| `11434` | Main | summaryEngine, insightsEngine, highlightsEngine, embedEngine |
| `11435` | Chat | chatEngine only |

| Method | Description |
| --- | --- |
| `isRunning(port)` | HTTP GET to `/api/tags` for health check |
| `startMain()` / `startChat()` / `startBoth()` | Spawn Ollama, wait up to 30s for readiness |
| `stopMain()` / `stopChat()` / `stopBoth()` | Kill only app-managed instances (`taskkill` on Windows) |
| `getStatus()` | Returns `{ main: { running, managed }, chat: { running, managed } }` |

Externally started Ollama instances are never killed — only processes spawned by the app are tracked and cleaned up on quit.

---

### `engine/ai/ollamaClient.js` & `chatOllamaClient.js`

Low-level HTTP clients for Ollama's streaming API.

```js
generate(model, prompt, onToken, requestId)  // POST /api/generate, token callback
embed(model, text)                           // POST /api/embeddings -> float[]
abort(requestId)                             // Cancel in-flight stream
```
`chatOllamaClient.js` is identical but targets port `11435` and adds `healthCheck()`.

---

### `engine/ai/openAIClient.js`

OpenAI SDK wrapper.

```js
chatCompletion(messages, onToken, requestId)  // Streaming or non-streaming chat
transcribe(audioFilePath, options)            // Whisper API file upload
abort(requestId)                              // Cancel streaming response
```
Includes a `globalThis.File` polyfill for Node.js < 20 (required by the OpenAI SDK for audio file uploads).

---

### `engine/ai/summaryEngine.js`

Generates meeting summaries in two modes.

| Method | When | Prompt requests |
| --- | --- | --- |
| `generateRolling(transcript)` | Every `"update"` event from whisper | Progressive summary update |
| `generateFinal(transcript)` | On `ai:stopRecording` | Structured: decisions, action items, risks |
| `getSummary()` | On `ai:getSummary` IPC | Returns cached `{ summary: string }` |

---

### `engine/ai/insightEngine.js`

Categorized question generation with a state-machine parser.

| Method | When | Count |
| --- | --- | --- |
| `generateRolling(transcript)` | Every **3 seconds** during recording (throttled in `main.js`) | 2-3 per category |
| `generate(transcript)` | On recording stop | 3-5 per category |
| `getInsights()` | On `ai:getInsights` IPC | Cached result |

**Output shape:**

```js
{
  followUp:  ["What specific steps were agreed on?", "Clarify the deployment timeline"],
  inMeeting: ["What are best practices for X?", "What challenges exist with Y?"]
}
```
**Parser:** Reads LLM response line-by-line with a state machine. Transitions categories on `FOLLOW-UP QUESTIONS:` / `IN-MEETING QUESTIONS:` headers. Strips bullets/numbers, deduplicates via `Set`, caps at last **7 items per category** to prevent memory growth.

---

### `engine/ai/highlightsEngine.js`

Key-moment extraction run once on recording stop.

```js
generateHighlights(transcript)  // Returns { highlights: string[] }
```
Wires `embedEngine` for optional semantic search (RAG path available but not active in default flow).

---

### `engine/ai/chatEngine.js`

Multi-provider conversational AI with independent history per provider.

| Method | Description |
| --- | --- |
| `chat(userInput)` | Adds to history, generates response, returns full response string |
| `getHistory()` | Conversation history for the current provider |
| `clearHistory()` | Resets history for the current provider |
| `abortCurrentRequest()` | Cancels the in-flight streaming request |

OpenAI uses the messages-array format; Ollama uses a manually constructed raw prompt with history embedded. System prompt: *"You are an AI assistant helping with general questions."*

---

### `engine/ai/embedEngine.js`

Semantic embedding and similarity search via `nomic-embed-text`.

```js
embedText(text)               // Returns float[] embedding vector
embedSegments(segments)       // Batch embed transcript chunks
search(query, memory, k=5)    // Top-k cosine similarity search
cosine(a, b)                  // (a · b) / (|a| x |b|)
```
Used for RAG-style semantic retrieval in the chat and highlights pipelines.

---

## 11. IPC Channel Reference

All communication goes through `preload.js` via `contextBridge`. The renderer process has no direct Node.js access.

### Recording & Real-Time Push

| Direction | Channel | Payload |
| --- | --- | --- |
| invoke → | `ai:startRecording` | — |
| invoke → | `ai:stopRecording` | — |
| ← push | `transcription:update` | `{ text, fullText, timestamp, speaker, speakerChanged, isPartial }` |
| ← push | `transcription:final` | `{ text, segments, speakerCount }` |
| ← push | `summary:update` | `{ summary: string }` |
| ← push | `insights:update` | `{ followUp: string[], inMeeting: string[] }` |
| ← push | `highlights:update` | `{ highlights: string[] }` |

### Data Retrieval

| Channel | Returns |
| --- | --- |
| `ai:getTranscript` | `{ transcript, segments, speakerCount }` |
| `ai:getSummary` | `{ summary }` |
| `ai:getInsights` | `{ followUp, inMeeting }` |
| `ai:getHighlights` | `{ highlights }` |

### Chat

| Channel | Payload |
| --- | --- |
| `ai:chat` | `message: string` → returns full response string |
| `ai:abortChat` | — → `{ success }` |
| `ai:getChatHistory` | — → message array |
| `ai:clearChatHistory` | — → `{ success }` |

### Model Management

| Channel | Payload |
| --- | --- |
| `models:getRegistry` | — → registry object |
| `models:download` | `modelId` → triggers download |
| `models:delete` | `modelId` |
| `models:setActive` | `modelId` |
| ← `models:downloadProgress` | `{ modelId, downloaded, total, percent }` |

### Configuration

| Channel | Payload |
| --- | --- |
| `config:getConfig` | — → full config summary |
| `config:setProvider` | `(service, provider)` → `{ success }` |
| `config:getProvider` | `service` → provider string |
| `config:updateSettings` | `(service, provider, settings)` → `{ success }` |
| `config:getApiKeyStatus` | — → `{ isSet, preview }` |
| `config:updateApiKey` | `newKey` → `{ success }` |
| `config:getHotkeys` | — → hotkey map |
| `config:updateHotkey` | `(action, newHotkey)` → `{ success }` |
| ← `config:changed` | full config object (broadcast to all windows) |
| ← `hotkeys:changed` | — |

### Ollama Management

| Channel | Description |
| --- | --- |
| `ollama:getStatus` | `{ main: { running, managed }, chat: { running, managed } }` |
| `ollama:startMain` / `ollama:stopMain` | Control port 11434 instance |
| `ollama:startChat` / `ollama:stopChat` | Control port 11435 instance |
| `ollama:startBoth` / `ollama:stopBoth` | Control both simultaneously |

### Window

| Channel | Description |
| --- | --- |
| `window:hide` | Hides overlay window (does not quit) |
| `app:quit` | Sets `app.isQuitting = true`, calls `app.quit()` |
| ← `open-panel` | Main → renderer: switch active panel (used by local shortcuts) |

---

## 12. Keyboard Shortcuts

All configurable in the Settings panel. Persisted to `engine/config.json`.

| Action | Default | Scope |
| --- | --- | --- |
| **Toggle overlay** | `Ctrl+Shift+H` | **Global** — works when app is not focused |
| Open Transcript panel | `Ctrl+1` | Local (overlay must be focused) |
| Open Summary panel | `Ctrl+2` | Local |
| Open Insights panel | `Ctrl+3` | Local |
| Open Highlights panel | `Ctrl+4` | Local |
| Open Chat panel | `Ctrl+5` | Local |
| Open Settings panel | `Ctrl+6` | Local |

**Global shortcut** (`Ctrl+Shift+H`): registered with Electron's `globalShortcut` API — fires even when the app is in the background or minimized.

**Local shortcuts** (`Ctrl+1-6`): registered with `electron-localshortcut` — fire only when the overlay window is focused. Automatically re-registered when the hotkey is changed in Settings.

---

## 13. Configuration

### `engine/config.json`

Runtime configuration file. Written by the app when the user changes settings. Do not edit manually while the app is running.

```json
{
  "whisperProvider": "openai",
  "chatProvider": "openai",
  "insightsProvider": "openai",
  "summaryProvider": "openai",
  "hotkeys": {
    "toggleWindow": "Ctrl+Shift+H",
    "transcript": "Ctrl+1",
    "summary": "Ctrl+2",
    "insights": "Ctrl+3",
    "highlights": "Ctrl+4",
    "chat": "Ctrl+5",
    "settings": "Ctrl+6"
  },
  "whisperSettings": {
    "openai": { "model": "whisper-1", "temperature": 0, "responseFormat": "text" },
    "ollama": { "model": "base.en" }
  },
  "chatSettings": {
    "openai": { "model": "gpt-4o-mini", "temperature": 0.7, "maxTokens": 2000 },
    "ollama": { "model": "llama3.1:8b" }
  },
  "insightsSettings": { "...": "same structure as chatSettings" },
  "summarySettings":  { "...": "same structure as chatSettings" }
}
```
### `engine/models.json`

Whisper model registry.

```json
{
  "activeModel": "small.en",
  "available": {
    "tiny.en": false,
    "base.en": true,
    "small.en": true,
    "medium.en": false,
    "large-v3": false
  }
}
```
### `.env`

```env
OPENAI_API_KEY=sk-proj-your-key-here
```
Read at startup via `dotenv`. Updated in-place when the user saves a new key from the Settings panel.

---

## 14. UI Layout

### Overlay Window

```text
+---------------------------------------------+
|  ClarityDesk                             [x] |  <- Title bar (drag to move)
+---------------------------------------------+
|  [*]  [T]  [S]  [I]  [H]  [C]  [Set] [End] |  <- Toolbar buttons
+---------------------------------------------+
|                                             |
|             Panel Content                   |  <- Dynamically loaded panel HTML
|     (transcript / summary / insights /      |
|      highlights / chat / settings)          |
|                                             |
+---------------------------------------------+
  Width: 620px  Height: full display height
  Position: horizontally centered, top of screen
  Frame: none  Background: transparent  Always-on-top: true
```
**Toolbar button map:** Record `[*]`, Transcript `T`, Summary `S`, Insights `I`, Highlights `H`, Chat `C`, Settings `[Set]`, End `[End]`

Panels are loaded from `overlay/panels/*.html` on demand (not pre-loaded). `overlay.js` handles routing, `latestInsights` / `currentPanel` state, and rendering.

### Insights Panel — Two-Column Layout

```text
+----------------------+----------------------+
|  FOLLOW-UP QUESTIONS |  IN-MEETING PROMPTS  |
|  (blue left border)  |  (orange left border)|
+----------------------+----------------------+
|  - Question 1        |  - Prompt 1          |
|  - Question 2        |  - Prompt 2          |
|  ...                 |  ...                 |
+----------------------+----------------------+
  CSS Grid: grid-template-columns: repeat(2, 1fr)
  Click any card -> opens Chat panel with question pre-filled
```
### Design System (`overlay/overlay.css`)

| Variable | Value | Use |
| --- | --- | --- |
| `--brand` | `#8055EA` | Buttons, active states, column headers |
| `--brand-glow` | `rgba(128,85,234,0.55)` | Glow effects |
| `--panel-bg-dark` | `rgba(10,10,14,0.55)` | Panel backgrounds |
| `--blur` | `22px` | `backdrop-filter: blur()` |
| Follow-up border | `#6aa9ff` | Blue — retrospective |
| In-meeting border | `#ffaa00` | Orange — active/urgent |

Hover effect on insight cards: `transform: translateX(2px)`, `filter: brightness(1.15)`.

---

## 15. Data & Execution Flows

### Recording Start

```text
User clicks Record
  -> overlay.js calls window.aiAPI.startRecording()
  -> IPC: ai:startRecording
  -> main.js: validates model exists (if Ollama whisper provider)
  -> whisperEngine.startRecording()
  -> audio.js: startAudio(callback) opens naudiodon PortAudio stream
```
### Real-Time Transcription Loop

```text
PortAudio frame arrives
  -> whisper.js: onAudioData(buffer) -> accumulates in audioBuffer
  -> Every 5 seconds:
      Write audioBuffer to temp WAV (16kHz 16-bit mono)
      transcribeChunk(wavPath, modelPath, last150Words)
        +- OpenAI:  client.audio.transcriptions.create({ file, model: "whisper-1" })
        +- Local:   spawn whisper/main.exe -m <model> -f <wav> --prompt <context>
      emit "update" { text, fullText, speaker, speakerChanged }
  -> main.js whisperEngine.on("update"):
      webContents.send("transcription:update", data)
      summaryEngine.generateRolling(fullText)        -> summary:update
      if (Date.now() - lastInsightTime >= 3000):
        lastInsightTime = Date.now()
        insightsEngine.generateRolling(fullText)     -> insights:update
```
### Recording Stop

```text
User clicks End
  -> overlay.js calls window.aiAPI.stopRecording()
  -> IPC: ai:stopRecording
  -> whisperEngine.stopRecording()
      Flush remaining audio buffer -> final transcribeChunk()
      emit "final" { text, segments, speakerCount }
  -> main.js: Promise.all([
        summaryEngine.generateFinal(transcript),
        insightsEngine.generate(transcript),
        highlightsEngine.generateHighlights(transcript)
    ])
  -> webContents.send("summary:update", ...)
  -> webContents.send("insights:update", ...)
  -> webContents.send("highlights:update", ...)
```
### Chat Flow

```text
User types message in chat panel
  -> window.aiAPI.chat(message)
  -> IPC: ai:chat
  -> chatEngine.chat(message)
      getProvider('chat') -> 'openai' or 'ollama'
      Append to history
      +- OpenAI:  stream via client.chat.completions.create()
      +- Ollama:  stream via chatOllamaClient.generate() (port 11435)
      Accumulate tokens -> return full response string
  -> overlay.js: append to chat UI, scroll to bottom
```
### Click-to-Chat (Insights → Chat)

```text
User clicks an insight card
  -> overlay.js: extract text from data-question attribute
  -> openPanel('chat')
  -> setTimeout 120ms (wait for panel animation to complete)
  -> Populate chat input field with insight text
  -> Auto-submit to chatEngine
```
---

## 16. Prerequisites

### Required for all modes

- **Windows 10/11 x64** — Whisper.cpp binary and naudiodon are Windows x64 only
- **Node.js 18+** and **npm**
- **Microphone** accessible at the OS level

### For OpenAI mode (default)

- **OpenAI API key** with access to `whisper-1` and `gpt-4o-mini`
- Internet connection

### For fully local/offline mode

- **Ollama** installed: <https://ollama.com>
- Pull models before first use:

```bash
ollama pull llama3.1:8b
ollama pull nomic-embed-text
```
- Download at least one Whisper GGML model from the Settings panel (or use the pre-included `base.en`)

---

## 17. Security & Privacy
Fully local execution mode (no external data transmission required)

| Concern | Implementation |
| --- | --- |
| **Screen-share invisibility** | `overlayWindow.setContentProtection(true)` — invisible to OBS, Zoom, Teams by default |
| **Disable screen protection** | Launch with `npm start -- --allow-recording` |
| **Context isolation** | `contextIsolation: true`, `nodeIntegration: false` on all `BrowserWindow` instances |
| **Renderer API surface** | Only methods explicitly listed in `preload.js` `contextBridge.exposeInMainWorld()` are accessible |
| **API key storage** | In `.env` on disk, never in renderer bundle, never in logs |
| **API key display** | Settings panel shows only a masked preview (`sk-...xxxx`) |
| **XSS prevention** | All user/AI content rendered via `escapeHtml()` (textContent → innerHTML pattern) |
| **Fully local option** | Every AI feature works offline: Ollama for LLM, Whisper.cpp for STT — no data sent externally |
| **No telemetry** | No analytics service, no crash reporting endpoint, no remote logging |
| **Ollama cleanup** | Only app-managed Ollama processes are killed on quit; external instances are untouched |

---

Built with Electron · Whisper.cpp · Ollama · OpenAI · naudiodon (PortAudio)
