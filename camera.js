import { calibrateBoard, createImpactTracker, detectionArea, grayscale } from "./camera-scoring.js";
import { dartLabel } from "./game.js";

const STEPS = [20, 6, 3, 11];
const SAMPLE_INTERVAL = 125;
const STATUSES = {
  initializing: "Cible dégagée et caméra fixe. Patientez pendant l’initialisation.",
  ready: "Prêt pour le prochain lancer. Attendez l’affichage du score avant de relancer.",
  clearing: "Retirez toutes les fléchettes. La détection reprend dès que la cible est dégagée.",
  paused: "Détection en pause.",
  motion: "Analyse de l’image…",
  ambiguous: "Impact incertain. Laissez la cible et la caméra immobiles.",
  "scene-changed": "L’image a changé. Stabilisez l’éclairage et recalibrez si la caméra a bougé.",
  "score-rejected": "Score non enregistré. Retirez les fléchettes pour reprendre la détection.",
};
const ERRORS = {
  NotAllowedError: "Accès à la caméra refusé. Vérifiez les permissions de ce site dans votre navigateur.",
  NotFoundError: "Aucune caméra détectée sur cet appareil.",
  NotReadableError: "Impossible d’ouvrir la caméra. Vérifiez si elle est utilisée par une autre application.",
  OverconstrainedError: "Cette caméra n’est plus disponible. Essayez de réactiver la caméra.",
};

export function createCameraInput(onScore, isPaused) {
  const $ = (id) => document.getElementById("camera-" + id);
  const video = $("video");
  const overlay = $("overlay");
  const preview = overlay.getContext("2d");
  const capture = document.createElement("canvas");
  const pixels = capture.getContext("2d", { willReadFrequently: true });
  const media = navigator.mediaDevices;
  let active = false;
  let stream = null;
  let cameraId;
  let pending = false;
  let generation = 0;
  let calibration = null;
  let points = null;
  let tracker = null;
  let lastImpact = null;
  let timer;
  let lastFrameTime = -1;
  let waiting = false;
  let context = null;

  function status(message) {
    const node = $("status");
    if (node.textContent !== message) node.textContent = message;
  }

  function drawOverlay() {
    if (!preview) return;
    const { width, height } = overlay;
    preview.clearRect(0, 0, width, height);
    if (calibration) {
      preview.lineWidth = 2;
      preview.strokeStyle = "#bef55b";
      preview.beginPath();
      for (let i = 0; i <= 72; i += 1) {
        const angle = i * Math.PI / 36;
        const [x, y] = calibration.toImage([Math.cos(angle), Math.sin(angle)]);
        if (i === 0) preview.moveTo(x * width, y * height);
        else preview.lineTo(x * width, y * height);
      }
      preview.stroke();
    }
    const markers = lastImpact ? [lastImpact.point] : points ?? [];
    for (const [x, y] of markers) {
      preview.beginPath();
      preview.arc(x * width, y * height, 5, 0, 2 * Math.PI);
      preview.fillStyle = lastImpact ? "#bef55b" : "#ffce85";
      preview.strokeStyle = "#171b13";
      preview.lineWidth = 2;
      preview.fill();
      preview.stroke();
    }
  }

  function render() {
    const ready = stream && video.readyState >= 2;
    $("stage").hidden = !stream;
    $("device-field").hidden = !stream || $("device").options.length < 2;
    $("device").disabled = waiting || pending;
    $("actions").hidden = !stream;
    $("toggle").disabled = !media?.getUserMedia || !pixels || !preview;
    $("toggle").textContent = pending ? "Annuler l’activation" : stream ? "Couper la caméra" : "Activer la caméra";
    $("calibrate").disabled = !ready || waiting;
    $("calibrate").textContent = points ? "Annuler la calibration" : "Calibrer la cible";
    $("score").hidden = !lastImpact;
    const score = lastImpact ? dartLabel(lastImpact.dart) + " · " + lastImpact.dart[0] * lastImpact.dart[1] + " pts" : "";
    if ($("score").textContent !== score) $("score").textContent = score;
    overlay.classList.toggle("camera-aim", Boolean(points));
    drawOverlay();
  }

  function resetCalibration() {
    calibration = null;
    points = null;
    tracker = null;
    lastImpact = null;
    lastFrameTime = -1;
  }

  function stop(message = "Activez la caméra pour cadrer la cible.") {
    generation += 1;
    clearInterval(timer);
    pending = false;
    waiting = false;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = null;
    video.srcObject = null;
    $("device").replaceChildren();
    resetCalibration();
    status(media?.getUserMedia ? message : "La caméra nécessite HTTPS ou localhost dans un navigateur compatible.");
    render();
  }

  function checkDimensions() {
    if (!video.videoWidth || !video.videoHeight) return;
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    if (overlay.width === width && overlay.height === height) return;
    overlay.width = capture.width = width;
    overlay.height = capture.height = height;
    $("stage").style.setProperty("--camera-ratio", String(video.videoWidth / video.videoHeight));
    resetCalibration();
    status("Cadrez toute la cible, puis calibrez-la.");
  }

  async function start(deviceId) {
    stop();
    const request = generation;
    pending = true;
    status("Autorisez l’accès à la caméra dans votre navigateur.");
    render();
    try {
      const source = await media.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 }, height: { ideal: 720 },
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
        },
      });
      if (!active || request !== generation) {
        for (const track of source.getTracks()) track.stop();
        return;
      }
      stream = source;
      const track = source.getVideoTracks()[0];
      cameraId = track.getSettings().deviceId || deviceId;
      track.addEventListener("ended", () => {
        if (stream === source) stop("Flux interrompu. Vous pouvez réactiver la caméra.");
      });
      video.srcObject = source;
      await video.play();
      if (request !== generation) return;
      pending = false;
      checkDimensions();
      status("Cadrez la cible vide, puis calibrez-la.");
      render();
      timer = setInterval(scan, SAMPLE_INTERVAL);

      const devices = media.enumerateDevices ? await media.enumerateDevices().catch(() => []) : [];
      if (request !== generation) return;
      const choices = devices.filter((device) => device.kind === "videoinput" && device.deviceId);
      $("device").replaceChildren(...choices.map((device, i) => new Option(
        device.label || "Caméra " + (i + 1), device.deviceId,
      )));
      if (choices.some((device) => device.deviceId === cameraId)) $("device").value = cameraId;
      render();
    } catch (error) {
      if (request !== generation) return;
      cameraId = undefined;
      stop(ERRORS[error.name] || "La caméra n’a pas pu démarrer. Vous pouvez réessayer.");
    }
  }

  function frame() {
    if (!stream || video.readyState < 2 || lastFrameTime === video.currentTime) return null;
    checkDimensions();
    if (!calibration) {
      render();
      return null;
    }
    try {
      lastFrameTime = video.currentTime;
      pixels.drawImage(video, 0, 0, capture.width, capture.height);
      return grayscale(pixels.getImageData(0, 0, capture.width, capture.height).data);
    } catch {
      status("Image momentanément indisponible.");
      return null;
    }
  }

  function nextStep() {
    status("Calibration " + (points.length + 1) + "/4 · Touchez le bord extérieur du double " + STEPS[points.length] + ".");
  }

  function choosePoint(event) {
    if (waiting || !points) return;
    const rect = overlay.getBoundingClientRect();
    const point = [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
    points.push(point);
    if (points.length < STEPS.length) {
      nextStep();
    } else {
      calibration = calibrateBoard(points);
      points = null;
      tracker = calibration ? createImpactTracker(calibration, detectionArea(calibration, capture.width, capture.height)) : null;
      status(tracker ? STATUSES.initializing
        : "Calibration imprécise. Cadrez toute la cible, puis recommencez dans l’ordre 20, 6, 3, 11.");
    }
    render();
  }

  $("toggle").addEventListener("click", () => {
    if (pending || stream) stop();
    else if (active) start(cameraId);
  });
  $("device").addEventListener("change", () => start($("device").value));
  $("calibrate").addEventListener("click", () => {
    if (points) {
      resetCalibration();
      status("Calibration annulée. Vous pouvez la recommencer.");
    } else {
      resetCalibration();
      points = [];
      nextStep();
    }
    render();
  });
  async function scan() {
    if (!tracker || !context || waiting || isPaused()) return;
    const image = frame();
    if (!image || !tracker) return;
    const result = tracker.sample(image, context.canScore);
    if (result.status !== "detected") {
      status(STATUSES[result.status]);
      return;
    }
    const before = context;
    const originalTracker = tracker;
    const stillCurrent = () => tracker === originalTracker && context === before && !isPaused() && !document.hidden;
    waiting = true;
    render();
    let applied;
    try {
      applied = await onScore(result.dart, before.actions, stillCurrent);
    } catch {
      applied = false;
    }
    if (tracker !== originalTracker) return;
    waiting = false;
    if (applied && context?.id === before.id && context.actions.length === before.actions.length + 1) {
      const turnEnded = context.turn !== before.turn;
      tracker.commit(image, turnEnded);
      lastImpact = result;
      status(turnEnded ? STATUSES.clearing : STATUSES.ready);
    } else {
      tracker.waitForClear();
      status(STATUSES["score-rejected"]);
    }
    render();
  }
  overlay.addEventListener("click", choosePoint);
  video.addEventListener("loadeddata", render);
  video.addEventListener("resize", () => {
    if (!stream) return;
    checkDimensions();
    render();
  });
  window.addEventListener("pagehide", () => stop());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (stream || pending)) stop();
  });
  if (!media?.getUserMedia) {
    status("La caméra nécessite HTTPS ou localhost dans un navigateur compatible.");
  } else if (!pixels || !preview) {
    status("Ce navigateur ne peut pas afficher l’aperçu de la caméra.");
  }

  return {
    show(next) {
      active = Boolean(next);
      if (!next) {
        context = null;
        if (stream || pending) stop();
      } else if (context?.actions !== next.actions || context?.id !== next.id || context?.canScore !== next.canScore) {
        const reset = context && (context.id !== next.id || context.turn !== next.turn
          || next.actions.length < context.actions.length);
        context = next;
        if (tracker && reset && !waiting) {
          lastImpact = null;
          tracker.waitForClear();
          status(STATUSES.clearing);
        }
      }
      render();
    },
  };
}
