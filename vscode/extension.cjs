const vscode = require("vscode");
const http = require("http");
const { spawn } = require("child_process");

const DEFAULT_PORT = 4555;
let statusItem;
let panel;
let pollTimer;
let serverProcess;

function activate(context) {
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 900);
  statusItem.command = "agentScreensaver.openPanel";
  statusItem.tooltip = "Open Agent Screensaver debug panel";
  statusItem.text = "$(sparkle) Agent Screensaver";
  statusItem.show();

  context.subscriptions.push(statusItem);
  context.subscriptions.push(vscode.commands.registerCommand("agentScreensaver.openPanel", () => openPanel(context)));
  context.subscriptions.push(vscode.commands.registerCommand("agentScreensaver.startServer", () => startServer()));
  context.subscriptions.push(vscode.commands.registerCommand("agentScreensaver.testWorking", () => postEvent({ state: "working", source: "VS Code", message: "VS Code extension is cooking." })));
  context.subscriptions.push(vscode.commands.registerCommand("agentScreensaver.testSuccess", () => postEvent({ state: "success", source: "VS Code", message: "VS Code extension shipped." })));

  pollTimer = setInterval(refreshStatus, 1500);
  context.subscriptions.push({ dispose: () => clearInterval(pollTimer) });
  context.subscriptions.push({ dispose: () => stopServerProcess() });

  refreshStatus();
  if (config().get("autoOpenPanel")) openPanel(context);
}

function deactivate() {
  clearInterval(pollTimer);
  stopServerProcess();
}

function config() {
  return vscode.workspace.getConfiguration("agentScreensaver");
}

function port() {
  return Number(config().get("port") || DEFAULT_PORT);
}

function baseUrl() {
  return `http://127.0.0.1:${port()}`;
}

function openPanel(context) {
  if (panel) {
    panel.reveal(vscode.ViewColumn.Beside);
    return;
  }

  panel = vscode.window.createWebviewPanel(
    "agentScreensaver",
    "Agent Screensaver Debug",
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: true
    }
  );
  panel.webview.html = panelHtml(panel.webview, context);
  panel.onDidDispose(() => {
    panel = undefined;
  });
}

function startServer() {
  if (serverProcess && !serverProcess.killed) {
    vscode.window.showInformationMessage("Agent Screensaver server is already starting/running.");
    return;
  }

  serverProcess = spawn("agent-screensaver", ["start", "--port", String(port())], {
    detached: true,
    stdio: "ignore"
  });
  serverProcess.unref();
  vscode.window.showInformationMessage(`Agent Screensaver sidecar started on ${baseUrl()}`);
}

function stopServerProcess() {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // best effort
    }
  }
}

async function refreshStatus() {
  try {
    const state = await getJson("/api/state");
    statusItem.text = `${iconForState(state.state)} Agent: ${labelForState(state.state)}`;
    statusItem.tooltip = `${state.message || "Agent Screensaver"}\n${baseUrl()}`;
  } catch {
    statusItem.text = "$(debug-disconnect) Agent Screensaver";
    statusItem.tooltip = `Sidecar offline. Hooks will auto-start it, or run: agent-screensaver start --port ${port()}`;
  }
}

function getJson(path) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${baseUrl()}${path}`, { method: "GET", timeout: 700 }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("timeout"));
    });
    req.end();
  });
}

function postEvent(event) {
  const body = JSON.stringify(event);
  return new Promise((resolve) => {
    const req = http.request(`${baseUrl()}/api/event`, {
      method: "POST",
      timeout: 700,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body)
      }
    }, (res) => {
      res.resume();
      res.on("end", resolve);
    });
    req.on("error", () => {
      vscode.window.showWarningMessage("Agent Screensaver sidecar is not running.");
      resolve();
    });
    req.on("timeout", () => {
      req.destroy();
      resolve();
    });
    req.end(body);
  });
}

function panelHtml() {
  const nonce = String(Date.now());
  const url = baseUrl();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${url} https: data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src ${url};">
  <title>Agent Screensaver</title>
  <style>
    body { margin: 0; min-height: 100vh; background: #080812; color: #f8f7ff; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; overflow: hidden; }
    .wrap { display: grid; grid-template-columns: minmax(0, 1fr) 220px; min-height: 100vh; }
    .stage { display: grid; place-items: center; padding: 28px; background: radial-gradient(circle at 20% 20%, rgba(255, 0, 128, .24), transparent 22rem), radial-gradient(circle at 78% 28%, rgba(0, 196, 255, .18), transparent 22rem), linear-gradient(135deg, #050510, #101124 60%, #080812); }
    .card { width: min(720px, 92%); border: 1px solid rgba(255,255,255,.16); border-radius: 8px; padding: 28px; background: rgba(8,8,18,.62); box-shadow: 0 28px 70px rgba(0,0,0,.35); }
    .eyebrow { color: #72f3ff; text-transform: uppercase; font-size: 11px; font-weight: 800; letter-spacing: .12em; }
    h1 { margin: 8px 0 8px; font-size: clamp(44px, 10vw, 86px); line-height: .9; letter-spacing: 0; }
    p { margin: 0; color: #cac7dc; font-size: 18px; line-height: 1.35; }
    .gif { display: grid; place-items: center; min-height: 260px; margin-top: 24px; border: 1px solid rgba(255,255,255,.13); border-radius: 8px; background: linear-gradient(90deg, rgba(255,0,128,.18), rgba(255,216,88,.14), rgba(55,255,139,.14), rgba(44,192,255,.14)); overflow: hidden; }
    img { max-width: 100%; max-height: 320px; object-fit: contain; }
    .fallback { display: none; position: relative; width: min(520px, 90%); height: 170px; overflow: hidden; }
    .trail { position: absolute; inset: 52px 120px 52px 0; background: linear-gradient(90deg, #ff3b7f 0 16%, #ffb84d 16% 32%, #fff45c 32% 48%, #55ff8b 48% 64%, #4cc9ff 64% 80%, #a855ff 80% 100%); animation: slide 1.4s linear infinite; }
    .cat { position: absolute; right: 42px; top: 44px; width: 96px; height: 82px; border-radius: 8px; background: #d7d5df; box-shadow: inset 0 -10px #aaa7b8; }
    .cat:before, .cat:after { content: ""; position: absolute; top: -18px; width: 28px; height: 28px; background: #d7d5df; transform: rotate(45deg); border-radius: 4px; }
    .cat:before { left: 12px; }
    .cat:after { right: 12px; }
    .face { position: absolute; inset: 0; }
    .face:before { content: "•  •"; position: absolute; left: 24px; top: 20px; color: #101124; font-size: 28px; letter-spacing: 18px; }
    .face:after { content: "w"; position: absolute; left: 38px; top: 43px; color: #101124; font-size: 26px; font-weight: 800; }
    @keyframes slide { from { transform: translateX(-40px); } to { transform: translateX(40px); } }
    .side { border-left: 1px solid rgba(255,255,255,.12); padding: 18px; background: #11111d; }
    button { width: 100%; min-height: 38px; margin-bottom: 8px; border: 1px solid rgba(255,255,255,.16); border-radius: 8px; background: rgba(255,255,255,.08); color: #fff; cursor: pointer; }
    button:hover { border-color: #72f3ff; }
    .small { margin-top: 12px; color: #aaa7be; font-size: 12px; word-break: break-word; }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="stage">
      <div class="card">
        <div class="eyebrow">Agent Screensaver</div>
        <h1 id="title">Waiting</h1>
        <p id="message">Waiting for your agent.</p>
        <div class="gif">
          <img id="gif" alt="Agent Screensaver GIF">
          <div id="fallback" class="fallback" aria-label="Animated fallback">
            <div class="trail"></div>
            <div class="cat"><div class="face"></div></div>
          </div>
        </div>
      </div>
    </section>
    <aside class="side">
      <button id="working">Working</button>
      <button id="success">Success</button>
      <button id="open">Open Debug Page</button>
      <div class="small" id="meta">${url}</div>
    </aside>
  </div>
  <script nonce="${nonce}">
    const title = document.getElementById("title");
    const msg = document.getElementById("message");
    const gif = document.getElementById("gif");
    const fallback = document.getElementById("fallback");
    const meta = document.getElementById("meta");
    const titles = { idle: "Waiting", thinking: "Thinking...", working: "Cooking", blocked: "Needs You", success: "Shipped", failed: "Bonked" };
    function render(s) {
      title.textContent = titles[s.state] || "Cooking";
      msg.textContent = s.message || "";
      fallback.style.display = "none";
      gif.style.display = "";
      gif.src = s.gifUrl || "https://media.giphy.com/media/sIIhZliB2McAo/giphy.gif";
      meta.textContent = (s.source || "agent") + " · " + (s.updatedAt || "");
    }
    gif.onerror = () => {
      gif.style.display = "none";
      fallback.style.display = "block";
    };
    fetch("${url}/api/state").then(r => r.json()).then(render).catch(() => {});
    const es = new EventSource("${url}/events");
    es.onmessage = event => render(JSON.parse(event.data));
    function post(state, message) {
      fetch("${url}/api/event", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state, source: "VS Code", message }) });
    }
    document.getElementById("working").onclick = () => post("working", "VS Code panel is cooking.");
    document.getElementById("success").onclick = () => post("success", "VS Code panel shipped.");
    document.getElementById("open").onclick = () => window.open("${url}");
  </script>
</body>
</html>`;
}

function iconForState(state) {
  return {
    idle: "$(sparkle)",
    thinking: "$(sync~spin)",
    working: "$(rocket)",
    blocked: "$(warning)",
    success: "$(check)",
    failed: "$(error)"
  }[state] || "$(sparkle)";
}

function labelForState(state) {
  return {
    idle: "idle",
    thinking: "thinking",
    working: "cooking",
    blocked: "blocked",
    success: "shipped",
    failed: "failed"
  }[state] || "ready";
}

module.exports = { activate, deactivate };
