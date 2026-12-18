import { calibrateBoard, calibrateWirePoints, createImpactTracker, detectionArea, grayscale } from "./camera-scoring.js";
import { cameraBoardMoved, cameraCrop, cameraViewModel, openCameraModel, refineCameraCalibration, trackNewTip } from "./camera-model.js";
import { BOARD_RING_RADII } from "./board.js";
import { dartLabel } from "./game.js";

const STEPS = [20, 6, 3, 11];
const SAMPLE_INTERVAL = 125;
const STATUSES = {
  initializing: "Cible dégagée et caméra fixe. Patientez pendant l’initialisation.",
  ready: "Prêt pour le prochain lancer. Attendez l’affichage du score avant de relancer.",
  clearing: "Retirez toutes les fléchettes. La détection reprend dès que la cible est dégagée.",
  paused: "Détection en pause.",
  motion: "Analyse de l’image…",
  confirming: "Vérification de la pointe détectée…",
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
  let model = null;
  let modelVariant;
  const attemptedModels = new Set();
  let modelReady = false;
  let modelUnavailable = false;
  let analysing = null;
  let calibrationEstimate = null;
  let alternateCalibration = null;
  let calibrationAttempt = 0;
  let calibrationRevision = 0;
  let seenTips = [];
  let candidateTip = null;
  let nextAnalysis = 0;

  function status(message) {
    const node = $("status");
    if (node.textContent !== message) node.textContent = message;
  }

  function drawOverlay() {
    if (!preview) return;
    const { width, height } = overlay;
    preview.clearRect(0, 0, width, height);
    if (calibration) {
      preview.beginPath();
      for (const radius of BOARD_RING_RADII) {
        for (let i = 0; i <= 72; i += 1) {
          const angle = i * Math.PI / 36;
          const [x, y] = calibration.toImage([radius * Math.cos(angle), radius * Math.sin(angle)]);
          if (i === 0) preview.moveTo(x * width, y * height);
          else preview.lineTo(x * width, y * height);
        }
      }
      preview.lineWidth = 1.5;
      preview.strokeStyle = "#bef55b9c";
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
    $("engine").hidden = !stream || !modelUnavailable;
    const score = lastImpact ? dartLabel(lastImpact.dart) + " · " + lastImpact.dart[0] * lastImpact.dart[1] + " pts" : "";
    if ($("score").textContent !== score) $("score").textContent = score;
    overlay.classList.toggle("camera-aim", Boolean(points));
    drawOverlay();
  }

  function resetCalibration() {
    calibrationRevision += 1;
    calibration = null;
    points = null;
    tracker = null;
    waiting = false;
    lastImpact = null;
    lastFrameTime = -1;
    calibrationEstimate = null;
    alternateCalibration = null;
    calibrationAttempt = 0;
    seenTips = [];
    candidateTip = null;
  }

  function stop(message = "Activez la caméra pour cadrer la cible.") {
    generation += 1;
    clearInterval(timer);
    pending = false;
    waiting = false;
    model?.close();
    model = analysing = null;
    modelVariant = undefined;
    attemptedModels.clear();
    modelReady = modelUnavailable = false;
    nextAnalysis = 0;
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
      startModel("d2");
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

  function modelFailed() {
    model?.close();
    model = null;
    modelReady = false;
    modelUnavailable = true;
    candidateTip = null;
    if (!tracker && !points) status("Cadrez la cible vide, puis calibrez-la.");
    render();
  }

  function startModel(variant) {
    model?.close();
    model = null;
    modelReady = false;
    modelVariant = variant;
    attemptedModels.add(variant);
    status("Chargement de DeepDarts. Cadrez la cible vide.");
    let activeModel;
    try {
      activeModel = openCameraModel(variant);
    } catch {
      modelFailed();
      return;
    }
    model = activeModel;
    activeModel.ready.then(() => {
      if (model === activeModel) modelReady = true;
    }, () => {
      if (model === activeModel) modelFailed();
    });
  }

  async function analyse(crop) {
    const activeModel = model;
    analysing = activeModel;
    try {
      const result = await activeModel.infer(video, crop);
      return activeModel === model ? result : null;
    } catch {
      if (activeModel === model) modelFailed();
      return null;
    } finally {
      if (activeModel === analysing) analysing = null;
    }
  }

  function installCalibration(next) {
    calibration = next;
    points = null;
    tracker = next ? createImpactTracker(next, detectionArea(next, capture.width, capture.height)) : null;
    seenTips = [];
    candidateTip = null;
    status(tracker ? STATUSES.initializing
      : "Calibration imprécise. Cadrez toute la cible, puis recommencez dans l’ordre 20, 6, 3, 11.");
    render();
  }

  async function autoCalibrate() {
    if (!modelReady || video.readyState < 2) return;
    const otherVariant = modelVariant === "d2" ? "d1" : "d2";
    if (calibrationAttempt >= 3 && !attemptedModels.has(otherVariant)) {
      calibrationAttempt = 0;
      startModel(otherVariant);
      return;
    }
    if (calibrationAttempt >= 3 && alternateCalibration) {
      startModel(alternateCalibration.variant);
      installCalibration(alternateCalibration.calibration);
      alternateCalibration = null;
      return;
    }
    const revision = calibrationRevision;
    status(calibrationAttempt < 3 ? "Recherche des repères de la cible…"
      : "Centrez la cible entière ou utilisez « Calibrer la cible ».");
    const crop = cameraCrop(video.videoWidth, video.videoHeight, null, calibrationAttempt);
    const prediction = await analyse(crop);
    if (!prediction || calibrationRevision !== revision || points || tracker || isPaused()) return;
    const observedBoard = prediction.anchors.every(Boolean) && calibrateWirePoints(prediction.anchors);
    if (observedBoard && prediction.tips.some(({ confidence, point }) =>
      confidence >= 0.6 && Math.hypot(...observedBoard.toBoard(point)) <= 1.2)) {
      calibrationEstimate = null;
      calibrationAttempt += 1;
      status("Dégagez la cible pour démarrer la calibration automatique.");
      nextAnalysis = performance.now() + 1500;
      return;
    }
    calibrationEstimate = refineCameraCalibration(calibrationEstimate, prediction.anchors);
    if (calibrationEstimate?.calibration) {
      const fitted = calibrationEstimate.calibration;
      if (modelVariant === "d2" && !attemptedModels.has("d1") && cameraViewModel(fitted, video.videoWidth, video.videoHeight) === "d1") {
        alternateCalibration = { variant: modelVariant, calibration: fitted };
        calibrationEstimate = null;
        calibrationAttempt = 0;
        startModel("d1");
      } else {
        installCalibration(fitted);
        alternateCalibration = null;
      }
    } else {
      if (!calibrationEstimate) calibrationAttempt += 1;
      nextAnalysis = performance.now() + (calibrationAttempt >= 3 ? 1500 : 350);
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
      const manual = calibrateBoard(points);
      if (manual && model) {
        const variant = cameraViewModel(manual, video.videoWidth, video.videoHeight);
        if (variant !== modelVariant) startModel(variant);
      }
      installCalibration(manual);
      return;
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
    if (!stream || !context || waiting || analysing || isPaused()) return;
    if (!tracker) {
      if (!points && performance.now() >= nextAnalysis) await autoCalibrate();
      return;
    }
    const image = frame();
    if (!image || !tracker) return;
    const before = context;
    const originalTracker = tracker;
    let result = tracker.sample(image, context.canScore, Boolean(model));
    if (result.status === "changed") {
      if (!modelReady) {
        status("Chargement de DeepDarts…");
        return;
      }
      if (performance.now() < nextAnalysis) return;
      status(candidateTip ? STATUSES.confirming : "Recherche de la pointe…");
      const prediction = await analyse(cameraCrop(video.videoWidth, video.videoHeight, calibration));
      if (!prediction || tracker !== originalTracker || context !== before || isPaused()) return;
      result = cameraBoardMoved(calibration, prediction.anchors) ? { status: "scene-changed" }
        : trackNewTip(prediction.tips, seenTips, calibration, candidateTip);
      candidateTip = result.candidate ?? null;
      if (result.status === "ambiguous" || result.status === "scene-changed") nextAnalysis = performance.now() + 450;
    } else {
      candidateTip = null;
      if (result.status === "clearing") seenTips = [];
    }
    if (result.status !== "detected") {
      status(STATUSES[result.status]);
      return;
    }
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
      if (turnEnded) seenTips = [];
      else if (result.board) seenTips.push(result);
      lastImpact = result;
      status(turnEnded ? STATUSES.clearing : STATUSES.ready);
    } else {
      tracker.waitForClear();
      seenTips = [];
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
          seenTips = [];
          candidateTip = null;
          tracker.waitForClear();
          status(STATUSES.clearing);
        }
      }
      render();
    },
  };
}
