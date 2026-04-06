// dashboard.js
const modelListDiv = document.getElementById("modelList");

// Load model registry and render
async function loadModels() {
    const registry = await window.modelsAPI.getRegistry();
    const modelInfo = [
        { id: "tiny.en", name: "Tiny (English)", size: "39 MB" },
        { id: "base.en", name: "Base (English)", size: "74 MB" },
        { id: "small.en", name: "Small (English)", size: "244 MB" },
        { id: "medium.en", name: "Medium (English)", size: "769 MB" },
        { id: "large-v3", name: "Large-v3", size: "3.1 GB" }
    ];

    modelListDiv.innerHTML = modelInfo.map(model => {
        const isDownloaded = registry.available[model.id];
        const isActive = registry.activeModel === model.id;

        return `
            <div class="model-item ${isActive ? 'active' : ''}">
                <div class="model-info">
                    <div class="model-name">${model.name}</div>
                    <div class="model-size">${model.size}</div>
                </div>
                <div class="model-actions">
                    ${!isDownloaded ? `
                        <button class="download-btn" onclick="downloadModel('${model.id}')">
                            Download
                        </button>
                    ` : `
                        <button class="active-btn" onclick="setActive('${model.id}')" ${isActive ? 'disabled' : ''}>
                            ${isActive ? 'Active' : 'Set Active'}
                        </button>
                        <button class="delete-btn" onclick="deleteModel('${model.id}')">
                            Delete
                        </button>
                    `}
                    <span class="progress" id="progress-${model.id}"></span>
                </div>
            </div>
        `;
    }).join("");
}

// Download model
async function downloadModel(modelId) {
    const progressSpan = document.getElementById(`progress-${modelId}`);
    progressSpan.textContent = "Downloading...";

    window.modelsAPI.onProgress((data) => {
        if (data.model === modelId) {
            progressSpan.textContent = `${data.percent}%`;
        }
    });

    try {
        await window.modelsAPI.download(modelId);
        progressSpan.textContent = "Complete!";
        setTimeout(() => loadModels(), 1000);
    } catch (err) {
        progressSpan.textContent = "Failed!";
        console.error(err);
    }
}

// Delete model
async function deleteModel(modelId) {
    if (confirm("Are you sure you want to delete this model?")) {
        await window.modelsAPI.delete(modelId);
        loadModels();
    }
}

// Set active model
async function setActive(modelId) {
    await window.modelsAPI.setActive(modelId);
    loadModels();
}

// Initialize
loadModels();
