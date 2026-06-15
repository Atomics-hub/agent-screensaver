const stateTitle = document.querySelector("#stateTitle");
const stateMessage = document.querySelector("#stateMessage");
const mainGif = document.querySelector("#mainGif");
const sourcePill = document.querySelector("#sourcePill");
const updatedPill = document.querySelector("#updatedPill");
const timeline = document.querySelector("#timeline");
const gifUpload = document.querySelector("#gifUpload");
const gifSelect = document.querySelector("#gifSelect");
const modeSelect = document.querySelector("#modeSelect");
const copyUrl = document.querySelector("#copyUrl");

const STATE_TITLES = {
  idle: "Waiting",
  thinking: "Thinking...",
  working: "Cooking",
  blocked: "Needs You",
  success: "Shipped",
  failed: "Bonked"
};

let selectedGifUrl = "";
let selectedMode = "compact";

init();

async function init() {
  await refreshConfig();
  await refreshGifs();
  await refreshState();
  bindControls();
  const events = new EventSource("/events");
  events.onmessage = (event) => renderState(JSON.parse(event.data));
}

function bindControls() {
  document.querySelectorAll("[data-state]").forEach((button) => {
    button.addEventListener("click", () => {
      const state = button.dataset.state;
      postEvent({
        state,
        source: "demo",
        message: demoMessage(state),
        gifUrl: selectedGifUrl,
        renderMode: selectedMode
      });
    });
  });

  gifUpload.addEventListener("change", async () => {
    const file = gifUpload.files?.[0];
    if (!file) return;
    const dataUrl = await readAsDataUrl(file);
    const response = await fetch("/api/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: file.name, dataUrl })
    });
    const result = await response.json();
    if (result.ok) {
      selectedGifUrl = result.gif.url;
      await refreshGifs();
      await postEvent({
        state: "working",
        source: "custom GIF",
        message: `Uploaded ${result.gif.name}`,
        gifUrl: selectedGifUrl,
        renderMode: selectedMode
      });
    } else {
      alert(result.error || "Upload failed");
    }
  });

  gifSelect.addEventListener("change", () => {
    selectedGifUrl = gifSelect.value;
    setGif(selectedGifUrl).then(() => postEvent({
      state: "working",
      source: "gif picker",
      message: "Swapped the agent GIF.",
      gifUrl: selectedGifUrl,
      renderMode: selectedMode
    }));
  });

  modeSelect.addEventListener("change", () => {
    selectedMode = modeSelect.value;
    setMode(selectedMode).then(() => postEvent({
      state: "idle",
      source: "mode picker",
      message: `Terminal mode: ${selectedMode}`,
      gifUrl: selectedGifUrl,
      renderMode: selectedMode
    }));
  });

  copyUrl.addEventListener("click", async () => {
    await navigator.clipboard.writeText(location.href);
    copyUrl.textContent = "Copied";
    setTimeout(() => (copyUrl.textContent = "Copy URL"), 900);
  });
}

async function refreshConfig() {
  const response = await fetch("/api/config");
  const config = await response.json();
  selectedGifUrl = config.gifUrl || "";
  selectedMode = config.renderMode || "compact";
  modeSelect.value = selectedMode;
}

async function refreshState() {
  const response = await fetch("/api/state");
  renderState(await response.json());
}

async function setGif(gifUrl) {
  await fetch("/api/gif", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gifUrl })
  });
}

async function setMode(mode) {
  await fetch("/api/mode", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode })
  });
}

async function refreshGifs() {
  const response = await fetch("/api/gifs");
  const gifs = await response.json();
  const all = [...gifs.builtIn, ...gifs.custom];
  gifSelect.innerHTML = "";
  all.forEach((gif) => {
    const option = document.createElement("option");
    option.value = gif.url;
    option.textContent = gif.name;
    gifSelect.append(option);
  });
  if (!selectedGifUrl && all[0]) selectedGifUrl = all[0].url;
  gifSelect.value = selectedGifUrl;
}

async function postEvent(payload) {
  await fetch("/api/event", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
}

function renderState(state) {
  if (state.gifUrl && state.gifUrl !== selectedGifUrl) {
    selectedGifUrl = state.gifUrl;
    if (gifSelect.value !== selectedGifUrl) gifSelect.value = selectedGifUrl;
  }
  if (state.renderMode && state.renderMode !== selectedMode) {
    selectedMode = state.renderMode;
    modeSelect.value = selectedMode;
  }
  const title = STATE_TITLES[state.state] || "Cooking";
  stateTitle.textContent = title;
  stateMessage.textContent = state.message || "";
  sourcePill.textContent = state.source || "agent";
  updatedPill.textContent = new Date(state.updatedAt).toLocaleTimeString();
  mainGif.src = state.gifUrl || selectedGifUrl;
  timeline.innerHTML = "";
  (state.timeline || []).forEach((item) => {
    const li = document.createElement("li");
    li.innerHTML = `<strong>${escapeHtml(STATE_TITLES[item.state] || item.state)} · ${escapeHtml(item.source || "agent")}</strong><span>${escapeHtml(item.message || "")}<br>${new Date(item.at).toLocaleTimeString()}</span>`;
    timeline.append(li);
  });
}

function demoMessage(state) {
  return {
    idle: "The agent is chilling.",
    thinking: "The agent is staring into the void.",
    working: "The agent is absolutely cooking.",
    blocked: "The agent needs a human thumb.",
    success: "The agent finished. Screenshot this.",
    failed: "The agent tripped over a stack trace."
  }[state] || "The agent is working.";
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
