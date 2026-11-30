import { calibrateBoard, detectDart, detectionArea, grayscale, scoreCameraPoint } from "./camera-scoring.js";
import { dartLabel } from "./game.js";

const STEPS = [20, 6, 3, 11];
const ERRORS = {
  NotAllowedError: "Accès à la caméra refusé. Vérifiez les permissions de ce site dans votre navigateur.",
  NotFoundError: "Aucune caméra détectée sur cet appareil.",
  NotReadableError: "Impossible d’ouvrir la caméra. Vérifiez si elle est utilisée par une autre application.",
  OverconstrainedError: "Cette caméra n’est plus disponible. Essayez de réactiver la caméra.",
};

export function createCameraInput(onScore) {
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
  let reference = null;
  let region = null;
  let proposal = null;
  let waiting = false;
  let context = null;

  function status(message) {
    $("status").textContent = message;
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
    const markers = proposal ? [proposal.point] : points ?? [];
    for (const [x, y] of markers) {
      preview.beginPath();
      preview.arc(x * width, y * height, 5, 0, 2 * Math.PI);
      preview.fillStyle = proposal ? "#bef55b" : "#ffce85";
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
    $("reference").disabled = !ready || !calibration || waiting;
    $("detect").disabled = !ready || !reference || waiting;
    $("proposal").hidden = !proposal;
    $("confirm").disabled = waiting;
    $("discard").disabled = waiting;
    overlay.classList.toggle("camera-aim", Boolean(points || calibration));
    if (proposal) {
      const [segment, multiplier] = proposal.dart;
      $("score").textContent = dartLabel(proposal.dart) + " · " + segment * multiplier + " pts";
    }
    drawOverlay();
  }

  function resetCalibration() {
    calibration = null;
    points = null;
    reference = null;
    region = null;
    proposal = null;
  }

  function stop(message = "Activez la caméra pour cadrer la cible.") {
    generation += 1;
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
      status("Cadrez toute la cible, puis calibrez-la.");
      render();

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
    if (!stream || video.readyState < 2) return null;
    checkDimensions();
    if (!calibration) {
      render();
      return null;
    }
    try {
      pixels.drawImage(video, 0, 0, capture.width, capture.height);
      return grayscale(pixels.getImageData(0, 0, capture.width, capture.height).data);
    } catch {
      status("Image momentanément indisponible. Réessayez quand l’aperçu est visible.");
      return null;
    }
  }

  function nextStep() {
    status("Calibration " + (points.length + 1) + "/4 · Touchez le bord extérieur du double " + STEPS[points.length] + ".");
  }

  function choosePoint(event) {
    if (waiting || (!points && !calibration)) return;
    const rect = overlay.getBoundingClientRect();
    const point = [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
    if (points) {
      points.push(point);
      if (points.length < 4) {
        nextStep();
      } else {
        calibration = calibrateBoard(points);
        points = null;
        region = calibration ? detectionArea(calibration, capture.width, capture.height) : null;
        status(calibration ? "Cible calibrée. Prenez une référence avant le lancer ou touchez directement un impact."
          : "Calibration imprécise. Cadrez toute la cible, puis recommencez dans l’ordre 20, 6, 3, 11.");
      }
    } else {
      const image = frame();
      if (!image) return;
      proposal = { point, dart: scoreCameraPoint(calibration, point), image };
      status("Vérifiez le score proposé. Touchez la pointe sur l’image pour corriger.");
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
  $("reference").addEventListener("click", () => {
    const image = frame();
    if (!image) return;
    reference = image;
    proposal = null;
    status("Référence prise. Lancez une fléchette, attendez que l’image se stabilise, puis lancez la détection.");
    render();
  });
  $("detect").addEventListener("click", () => {
    const image = frame();
    if (!image || !reference || !region) return;
    const result = detectDart(reference, image, calibration, region);
    proposal = null;
    if (result.status === "detected") {
      proposal = { point: result.point, dart: result.dart, image };
      status("Impact estimé. Vérifiez la pointe ou touchez le bon emplacement avant de valider.");
    } else if (result.status === "scene-changed") {
      status("L’image a beaucoup changé. Si la caméra a bougé, recalibrez. Vous pouvez aussi toucher l’impact.");
    } else {
      status("Impact incertain. Attendez que l’image soit stable ou touchez la pointe sur l’aperçu.");
    }
    render();
  });
  $("discard").addEventListener("click", () => {
    proposal = null;
    status("Proposition ignorée. Relancez la détection ou touchez l’impact.");
    render();
  });
  $("confirm").addEventListener("click", async () => {
    if (!proposal || !context || waiting) return;
    const { dart, image } = proposal;
    const before = context;
    const request = generation;
    const originalCalibration = calibration;
    waiting = true;
    render();
    const applied = await onScore(dart, before.actions);
    if (request !== generation) return;
    waiting = false;
    proposal = null;
    if (!applied) {
      status("Score non enregistré. Vérifiez le tour en cours, puis recommencez.");
    } else if (context?.id === before.id && context.turn === before.turn && calibration === originalCalibration) {
      reference = image;
      status("Score enregistré. Laissez les fléchettes en place avant le prochain lancer.");
    }
    render();
  });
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
      } else if (context?.actions !== next.actions || context?.id !== next.id) {
        const changedTurn = context && context.turn !== next.turn;
        context = next;
        reference = null;
        proposal = null;
        if (calibration) {
          status(changedTurn ? "Nouveau tour. Retirez les fléchettes, puis prenez une nouvelle référence."
            : "Prenez une nouvelle référence ou touchez l’impact sur l’image.");
        }
      }
      render();
    },
  };
}
