import { MODEL_SIZE } from "./camera-model/keypoints.js";
import { calibrateWirePoints, scoreCameraPoint } from "./camera-scoring.js";

const MATCH_DISTANCE = 0.038;
const CONFIRM_DISTANCE = 0.022;

function distance([x, y], [u, v]) {
  return Math.hypot(x - u, y - v);
}

export function cameraCrop(width, height, calibration, attempt = 0) {
  if (!calibration) {
    const side = [Math.min(width, height), Math.max(width, height), Math.min(width, height) * 0.8][attempt % 3];
    return { x: (width - side) / 2, y: (height - side) / 2, side, width, height };
  }
  const perimeter = Array.from({ length: 32 }, (_, index) => {
    const angle = index * Math.PI / 16;
    return calibration.toImage([Math.cos(angle), Math.sin(angle)]);
  });
  const xs = perimeter.map(([x]) => x * width);
  const ys = perimeter.map(([, y]) => y * height);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const spanX = Math.max(...xs) - x;
  const spanY = Math.max(...ys) - y;
  const side = 1.34 * Math.max(spanX, spanY);
  return { x: x + (spanX - side) / 2, y: y + (spanY - side) / 2, side, width, height };
}

export function mapKeypoints({ tips, anchors }, crop) {
  const mapPoint = ([x, y]) => [(crop.x + x * crop.side) / crop.width, (crop.y + y * crop.side) / crop.height];
  return {
    tips: tips.map(({ point, confidence }) => ({ point: mapPoint(point), confidence })),
    anchors: anchors.map((anchor) => anchor && mapPoint(anchor.point)),
  };
}

export function refineCameraCalibration(previous, anchors) {
  if (anchors.some((point) => !point)) return null;
  const calibration = calibrateWirePoints(anchors);
  if (!calibration || !previous) return calibration ? { anchors } : null;
  const shifts = previous.anchors.map((point, index) => distance(calibration.toBoard(point), calibration.toBoard(anchors[index])));
  if (shifts.some((shift) => shift > 0.045)) return { anchors };
  const average = anchors.map(([x, y], index) => [(previous.anchors[index][0] + x) / 2, (previous.anchors[index][1] + y) / 2]);
  return { anchors, calibration: calibrateWirePoints(average) };
}

export function cameraViewModel(calibration, width, height) {
  const length = (first, second) => {
    const [x, y] = calibration.toImage(first);
    const [u, v] = calibration.toImage(second);
    return Math.hypot((u - x) * width, (v - y) * height);
  };
  const horizontal = length([-1, 0], [1, 0]);
  const vertical = length([0, -1], [0, 1]);
  return Math.min(horizontal, vertical) >= 0.88 * Math.max(horizontal, vertical) ? "d1" : "d2";
}

export function cameraBoardMoved(calibration, anchors) {
  if (anchors.some((point) => !point)) return false;
  const updated = calibrateWirePoints(anchors);
  if (!updated) return false;
  const landmarks = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  return landmarks.filter((point) => distance(calibration.toBoard(updated.toImage(point)), point) > 0.075).length >= 3;
}

export function trackNewTip(tips, committed, calibration, previous) {
  const candidates = tips.map(({ point, confidence }) => ({ point, confidence, board: calibration.toBoard(point) }))
    .filter(({ board, confidence }) => Math.hypot(...board) <= (confidence >= 0.65 ? 1.2 : 1.04));
  const pairs = committed.flatMap((tip, index) => candidates.map((candidate, other) => ({
    index, other, distance: distance(tip.board, candidate.board),
  }))).filter((pair) => pair.distance <= MATCH_DISTANCE).sort((a, b) => a.distance - b.distance);
  const matched = new Set();
  const known = new Set();
  for (const { index, other } of pairs) {
    if (known.has(index) || matched.has(other)) continue;
    known.add(index);
    matched.add(other);
  }
  const fresh = candidates.filter((_, index) => !matched.has(index));
  if (fresh.length !== 1 || known.size !== committed.length) return { status: "ambiguous" };
  const candidate = fresh[0];
  const dart = scoreCameraPoint(calibration, candidate.point);
  if (!previous || distance(previous.board, candidate.board) > CONFIRM_DISTANCE || String(previous.dart) !== String(dart)) {
    return { status: "confirming", candidate: { ...candidate, dart } };
  }
  const point = [(previous.point[0] + candidate.point[0]) / 2, (previous.point[1] + candidate.point[1]) / 2];
  const board = calibration.toBoard(point);
  return { status: "detected", point, board, dart };
}

export function openCameraModel(variant = "d2") {
  const url = new URL("./camera-model/worker.js", import.meta.url);
  url.searchParams.set("model", variant);
  const worker = new Worker(url, { type: "module" });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = MODEL_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let pending;
  let nextId = 0;
  let timer;

  function finish(error, result) {
    if (!pending) return;
    clearTimeout(timer);
    const { resolve, reject } = pending;
    pending = null;
    if (error) reject(new Error(error));
    else resolve(result);
  }

  const ready = new Promise((resolve, reject) => {
    pending = { id: undefined, resolve, reject };
    timer = setTimeout(() => finish("DeepDarts initialization timed out"), 90000);
  });
  worker.onmessage = ({ data }) => {
    if (pending && data.id === pending.id) finish(data.error, data.result);
  };
  worker.onerror = (error) => finish(error.message || "DeepDarts worker failed");

  return {
    ready,
    async infer(video, crop) {
      context.fillStyle = "#727272";
      context.fillRect(0, 0, MODEL_SIZE, MODEL_SIZE);
      const scale = MODEL_SIZE / crop.side;
      context.drawImage(video, -crop.x * scale, -crop.y * scale, crop.width * scale, crop.height * scale);
      const { data } = context.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE);
      const result = await new Promise((resolve, reject) => {
        const id = ++nextId;
        pending = { id, resolve, reject };
        timer = setTimeout(() => finish("DeepDarts prediction timed out"), 12000);
        worker.postMessage({ id, rgba: data }, [data.buffer]);
      });
      return mapKeypoints(result, crop);
    },
    close() {
      worker.terminate();
      finish("DeepDarts closed");
    },
  };
}
