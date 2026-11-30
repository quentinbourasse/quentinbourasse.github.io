const videoFeed = document.querySelector("#videoFeed");
const overlay = document.querySelector("#overlay");
const ctx = overlay.getContext("2d");

const totalLabel = document.querySelector("#totalLabel");
const totalScore = document.querySelector("#totalScore");
const currentPlayer = document.querySelector("#currentPlayer");
const lastScore = document.querySelector("#lastScore");
const stateLabel = document.querySelector("#stateLabel");
const calibrationLabel = document.querySelector("#calibrationLabel");
const referenceLabel = document.querySelector("#referenceLabel");
const throwCount = document.querySelector("#throwCount");
const gameModeLabel = document.querySelector("#gameModeLabel");
const scoreboard = document.querySelector("#scoreboard");
const gameSetupForm = document.querySelector("#gameSetupForm");
const gameModeSelect = document.querySelector("#gameModeSelect");
const playerCountSelect = document.querySelector("#playerCountSelect");
const playerNameFields = document.querySelector("#playerNameFields");

const buttons = {
  calibrate: document.querySelector("#calibrateButton"),
  reference: document.querySelector("#referenceButton"),
  detect: document.querySelector("#detectButton"),
  manual: document.querySelector("#manualButton"),
  debug: document.querySelector("#debugButton"),
  reset: document.querySelector("#resetButton"),
  toggleGameSetup: document.querySelector("#toggleGameSetupButton"),
};

let mode = "idle";
let calibrationClicks = [];
let lastState = null;
let authToken = localStorage.getItem("dartsAuthToken") || "";

function authQuery() {
  return authToken ? `?token=${encodeURIComponent(authToken)}` : "";
}

function loadTokenFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const tokenFromUrl = params.get("token");
  if (tokenFromUrl) {
    authToken = tokenFromUrl;
    localStorage.setItem("dartsAuthToken", authToken);
    window.history.replaceState(null, "", window.location.pathname);
  }
}

function promptForAuthToken() {
  const typedToken = window.prompt("Token d'accès");
  if (typedToken) {
    authToken = typedToken.trim();
    localStorage.setItem("dartsAuthToken", authToken);
  }
}

function updateVideoFeed() {
  videoFeed.src = `/video_feed${authQuery()}`;
}

function ensureVideoFeedStarted() {
  if (!videoFeed.getAttribute("src")) {
    updateVideoFeed();
  }
}

function clearBadAuthToken() {
  localStorage.removeItem("dartsAuthToken");
  authToken = "";
}

function requestAuthRetry() {
  clearBadAuthToken();
  promptForAuthToken();
  if (!authToken) {
    stateLabel.textContent = "Token requis";
    return false;
  }
  updateVideoFeed();
  return true;
}

async function api(path, body = {}) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Darts-Token": authToken,
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Erreur API");
  }
  return payload;
}

async function refreshState() {
  const response = await fetch("/api/state", {
    headers: { "X-Darts-Token": authToken },
  });
  if (response.status === 401) {
    if (requestAuthRetry()) {
      await refreshState();
    }
    return;
  }
  lastState = await response.json();
  ensureVideoFeedStarted();
  renderState();
}

function renderState() {
  if (!lastState) {
    return;
  }

  const game = lastState.game;
  const current = game?.players?.[game.current_player_index];
  totalLabel.textContent = game?.mode === "CRICKET" ? "Points" : "Score";
  currentPlayer.textContent = current?.name || "-";
  totalScore.textContent = current?.remaining ?? current?.cricket?.points ?? current?.free_total ?? 0;
  throwCount.textContent = lastState.throws ?? 0;
  calibrationLabel.textContent = lastState.calibrated ? "Oui" : "Non";
  referenceLabel.textContent = lastState.reference_ready ? "Oui" : "Non";
  gameModeLabel.textContent = formatGameMode(game?.mode);

  if (lastState.last_score) {
    const score = lastState.last_score;
    lastScore.textContent = `${score.score} ${score.zone}`;
  } else {
    lastScore.textContent = "-";
  }

  if (mode === "calibration") {
    const labels = ["Centre", "Segment 20", "Double ext."];
    stateLabel.textContent = labels[calibrationClicks.length] || "Calibration";
  } else if (mode === "manual") {
    stateLabel.textContent = "Correction";
  } else if (lastState.calibrated && lastState.reference_ready) {
    stateLabel.textContent = "Prêt";
  } else if (lastState.calibrated) {
    stateLabel.textContent = "Référence";
  } else {
    stateLabel.textContent = "Calibrer";
  }

  buttons.calibrate.classList.toggle("active", mode === "calibration");
  buttons.manual.classList.toggle("active", mode === "manual");
  renderScoreboard();
  drawOverlay();
}

function formatGameMode(gameMode) {
  if (gameMode === "301" || gameMode === "501") {
    return gameMode;
  }
  if (gameMode === "CRICKET") {
    return "Cricket";
  }
  return "Libre";
}

function renderScoreboard() {
  const game = lastState?.game;
  if (!game?.players?.length) {
    scoreboard.innerHTML = "";
    return;
  }

  scoreboard.innerHTML = game.players.map((player, index) => {
    const classes = ["score-row"];
    if (index === game.current_player_index) {
      classes.push("current");
    }
    if (game.winner === player.name) {
      classes.push("winner");
    }

    if (game.mode === "CRICKET") {
      const marks = player.cricket?.marks || {};
      const cells = ["20", "19", "18", "17", "16", "15", "BULL"]
        .map((target) => `<span>${target} ${markText(marks[target] || 0)}</span>`)
        .join("");
      return `
        <div class="${classes.join(" ")}">
          <span class="score-name">${escapeHtml(player.name)}</span>
          <span class="score-value">${player.cricket?.points || 0}</span>
          <div class="cricket-grid">${cells}</div>
        </div>
      `;
    }

    const value = player.remaining ?? player.free_total ?? 0;
    return `
      <div class="${classes.join(" ")}">
        <span class="score-name">${escapeHtml(player.name)}</span>
        <span class="score-value">${value}</span>
      </div>
    `;
  }).join("");
}

function markText(count) {
  if (count <= 0) {
    return "-";
  }
  if (count === 1) {
    return "/";
  }
  if (count === 2) {
    return "X";
  }
  return "✓";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function setMode(nextMode) {
  mode = nextMode;
  if (mode !== "calibration") {
    calibrationClicks = [];
  }
  renderState();
}

function displayedImageRect() {
  return videoFeed.getBoundingClientRect();
}

function imagePointFromEvent(event) {
  const rect = displayedImageRect();
  const naturalWidth = videoFeed.naturalWidth || rect.width;
  const naturalHeight = videoFeed.naturalHeight || rect.height;
  const x = ((event.clientX - rect.left) / rect.width) * naturalWidth;
  const y = ((event.clientY - rect.top) / rect.height) * naturalHeight;
  return [Math.round(x), Math.round(y)];
}

function canvasPointFromImagePoint(point) {
  const rect = displayedImageRect();
  const naturalWidth = videoFeed.naturalWidth || rect.width;
  const naturalHeight = videoFeed.naturalHeight || rect.height;
  return [
    (point[0] / naturalWidth) * rect.width,
    (point[1] / naturalHeight) * rect.height,
  ];
}

function syncOverlaySize() {
  const rect = displayedImageRect();
  overlay.style.left = `${videoFeed.offsetLeft}px`;
  overlay.style.top = `${videoFeed.offsetTop}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  overlay.width = Math.max(1, Math.round(rect.width));
  overlay.height = Math.max(1, Math.round(rect.height));
  drawOverlay();
}

function drawMarker(point, color, label) {
  const [x, y] = canvasPointFromImagePoint(point);
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 13px Arial";
  ctx.fillText(label, x + 11, y - 10);
}

function drawOverlay() {
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  calibrationClicks.forEach((point, index) => {
    drawMarker(point, "#f0c05a", `${index + 1}`);
  });
  if (lastState?.last_detection?.impact_point) {
    drawMarker(lastState.last_detection.impact_point, "#ef6b63", "impact");
  }
}

async function handleStageClick(event) {
  const point = imagePointFromEvent(event);
  try {
    if (mode === "calibration") {
      calibrationClicks.push(point);
      if (calibrationClicks.length === 3) {
        lastState = await api("/api/calibration", {
          center: calibrationClicks[0],
          top_direction_point: calibrationClicks[1],
          double_outer_point: calibrationClicks[2],
        });
        setMode("idle");
      } else {
        renderState();
      }
    } else if (mode === "manual") {
      lastState = await api("/api/manual-score", { point });
      setMode("idle");
    }
  } catch (error) {
    stateLabel.textContent = error.message;
  }
}

buttons.calibrate.addEventListener("click", () => {
  calibrationClicks = [];
  setMode("calibration");
});

buttons.manual.addEventListener("click", () => {
  setMode(mode === "manual" ? "idle" : "manual");
});

buttons.reference.addEventListener("click", async () => {
  try {
    lastState = await api("/api/reference");
    renderState();
  } catch (error) {
    stateLabel.textContent = error.message;
  }
});

buttons.detect.addEventListener("click", async () => {
  try {
    lastState = await api("/api/detect");
    renderState();
  } catch (error) {
    stateLabel.textContent = error.message;
  }
});

buttons.debug.addEventListener("click", async () => {
  try {
    lastState = await api("/api/debug");
    stateLabel.textContent = "Debug sauvé";
    renderState();
  } catch (error) {
    stateLabel.textContent = error.message;
  }
});

buttons.reset.addEventListener("click", async () => {
  try {
    lastState = await api("/api/reset");
    renderState();
  } catch (error) {
    stateLabel.textContent = error.message;
  }
});

buttons.toggleGameSetup.addEventListener("click", () => {
  gameSetupForm.hidden = !gameSetupForm.hidden;
});

playerCountSelect.addEventListener("change", renderPlayerNameFields);

gameSetupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const players = Array.from(playerNameFields.querySelectorAll("input"))
    .map((input, index) => input.value.trim() || `Joueur ${index + 1}`);
  try {
    lastState = await api("/api/game/new", {
      mode: gameModeSelect.value,
      players,
    });
    gameSetupForm.hidden = true;
    renderState();
  } catch (error) {
    stateLabel.textContent = error.message;
  }
});

function renderPlayerNameFields() {
  const count = Number(playerCountSelect.value);
  const existing = Array.from(playerNameFields.querySelectorAll("input"))
    .map((input) => input.value);
  playerNameFields.innerHTML = "";
  for (let index = 0; index < count; index += 1) {
    const label = document.createElement("label");
    label.textContent = `Nom joueur ${index + 1}`;
    const input = document.createElement("input");
    input.type = "text";
    input.name = `player${index + 1}`;
    input.autocomplete = "off";
    input.value = existing[index] || `Joueur ${index + 1}`;
    label.appendChild(input);
    playerNameFields.appendChild(label);
  }
}

document.querySelector("#stage").addEventListener("click", handleStageClick);
window.addEventListener("resize", syncOverlaySize);
videoFeed.addEventListener("load", syncOverlaySize);

new ResizeObserver(syncOverlaySize).observe(document.querySelector("#stage"));
loadTokenFromUrl();
renderPlayerNameFields();
refreshState();
setInterval(refreshState, 2500);
