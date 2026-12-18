import { dartAtBoardPoint } from "./board.js";

const CARDINAL_POINTS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const WIRE_POINTS = CARDINAL_POINTS.map((_, index) => {
  const angle = index * Math.PI / 2 - Math.PI / 20;
  return [Math.sin(angle), -Math.cos(angle)];
});

function fitProjection(from, to) {
  const rows = from.flatMap(([x, y], index) => {
    const [u, v] = to[index];
    return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
  });
  for (let col = 0; col < 8; col += 1) {
    let pivot = col;
    for (let i = col + 1; i < 8; i += 1) {
      if (Math.abs(rows[i][col]) > Math.abs(rows[pivot][col])) pivot = i;
    }
    if (Math.abs(rows[pivot][col]) < 1e-7) return null;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    const divisor = rows[col][col];
    rows[col] = rows[col].map((value) => value / divisor);
    for (let i = 0; i < 8; i += 1) {
      if (i === col) continue;
      const factor = rows[i][col];
      rows[i] = rows[i].map((value, j) => value - factor * rows[col][j]);
    }
  }
  const [a, b, c, d, e, f, g, h] = rows.map((row) => row[8]);
  return ([x, y]) => {
    const denominator = g * x + h * y + 1;
    return [(a * x + b * y + c) / denominator, (d * x + e * y + f) / denominator];
  };
}

export function calibrateBoard(points, landmarks = CARDINAL_POINTS) {
  if (points.length !== 4 || !points.every((point) => point.length === 2
    && point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1))) return null;

  // The four outside doubles must form a clockwise, non-degenerate quadrilateral.
  const convex = points.every(([x, y], index) => {
    const [nx, ny] = points[(index + 1) % 4];
    const [mx, my] = points[(index + 2) % 4];
    return (nx - x) * (my - ny) - (ny - y) * (mx - nx) > 0.006;
  });
  if (!convex) return null;
  const toBoard = fitProjection(points, landmarks);
  const toImage = fitProjection(landmarks, points);
  if (!toBoard || !toImage) return null;

  // Reject a perspective for which the projected ring would cross the horizon or leave the frame.
  for (let i = 0; i < 72; i += 1) {
    const angle = i * Math.PI / 36;
    const framePoint = toImage([Math.cos(angle), Math.sin(angle)]);
    if (framePoint.some((value) => !Number.isFinite(value) || value < -0.02 || value > 1.02)) return null;
  }
  return { toBoard, toImage };
}

export function calibrateWirePoints(points) {
  return calibrateBoard([points[0], points[3], points[1], points[2]], WIRE_POINTS);
}

export function scoreCameraPoint(calibration, point) {
  const boardPoint = calibration.toBoard(point);
  if (!boardPoint.every(Number.isFinite)) return [0, 1];
  return dartAtBoardPoint(boardPoint);
}

export function grayscale(pixels) {
  const gray = new Uint8Array(pixels.length / 4);
  for (let i = 0; i < gray.length; i += 1) {
    const offset = i * 4;
    gray[i] = (pixels[offset] * 77 + pixels[offset + 1] * 150 + pixels[offset + 2] * 29) >> 8;
  }
  return gray;
}

export function detectionArea(calibration, width, height) {
  const area = new Uint8Array(width * height);
  let size = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [u, v] = calibration.toBoard([(x + 0.5) / width, (y + 0.5) / height]);
      if (u * u + v * v > 1.25 ** 2 || !Number.isFinite(u + v)) continue;
      area[y * width + x] = 1;
      size += 1;
    }
  }
  return { area, size, width, height };
}

function analyzeComponent(pixels, count, width, height, calibration, minLength) {
  let xTotal = 0;
  let yTotal = 0;
  for (let i = 0; i < count; i += 1) {
    xTotal += pixels[i] % width;
    yTotal += Math.floor(pixels[i] / width);
  }
  const meanX = xTotal / count;
  const meanY = yTotal / count;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (let i = 0; i < count; i += 1) {
    const dx = pixels[i] % width - meanX;
    const dy = Math.floor(pixels[i] / width) - meanY;
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  const spread = Math.hypot(xx - yy, 2 * xy);
  const aspect = Math.sqrt((xx + yy + spread) / Math.max(xx + yy - spread, count / 12));
  if (aspect < 2.1) return null;

  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const vx = Math.cos(angle);
  const vy = Math.sin(angle);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const projection = (pixels[i] % width - meanX) * vx + (Math.floor(pixels[i] / width) - meanY) * vy;
    min = Math.min(min, projection);
    max = Math.max(max, projection);
  }
  if (max - min < minLength) return null;

  const ends = Array.from({ length: 2 }, () => ({ width: 0, tipPixels: 0, x: 0, y: 0 }));
  const margin = Math.min(4, (max - min) * 0.16);
  for (let i = 0; i < count; i += 1) {
    const x = pixels[i] % width;
    const y = Math.floor(pixels[i] / width);
    const projection = (x - meanX) * vx + (y - meanY) * vy;
    const end = projection <= min + margin ? ends[0] : projection >= max - margin ? ends[1] : null;
    if (!end) continue;
    end.width += 1;
    if (Math.min(projection - min, max - projection) > 1.5) continue;
    end.tipPixels += 1;
    end.x += x + 0.5;
    end.y += y + 0.5;
  }
  const candidates = ends.map((end) => {
    const point = [end.x / end.tipPixels / width, end.y / end.tipPixels / height];
    return { point, width: end.width, radius: Math.hypot(...calibration.toBoard(point)) };
  }).filter((end) => end.radius <= 1.04);
  if (!candidates.length) return null;
  const [first, second] = candidates;
  const tip = !second || first.width < second.width * 0.68 ? first
    : second.width < first.width * 0.68 ? second : null;
  // Where both ends could be the tip, only accept a score they agree on.
  const uncertain = !tip && String(scoreCameraPoint(calibration, first.point)) !== String(scoreCameraPoint(calibration, second.point));
  return { point: (tip ?? first).point, uncertain, quality: count * Math.min(aspect, 8) };
}

function lightingShift(reference, current, { area, size }) {
  let delta = 0;
  for (let i = 0; i < area.length; i += 1) {
    if (area[i]) delta += current[i] - reference[i];
  }
  return delta / size;
}

export function detectDart(reference, current, calibration, region) {
  const { area, size, width, height } = region;
  if (reference.length !== area.length || current.length !== area.length || !size) {
    return { status: "scene-changed" };
  }

  const bias = lightingShift(reference, current, region);
  if (Math.abs(bias) > 22) return { status: "scene-changed" };
  const mask = new Uint8Array(area.length);
  let changed = 0;
  for (let i = 0; i < area.length; i += 1) {
    if (!area[i] || Math.abs(current[i] - reference[i] - bias) < 28) continue;
    mask[i] = 1;
    changed += 1;
  }
  if (changed > size * 0.14) return { status: "scene-changed" };
  const minimum = Math.max(10, Math.round(size * 0.00017));
  if (changed < minimum) return { status: "no-dart" };

  const queue = new Uint32Array(changed);
  const candidates = [];
  for (let i = 0; i < mask.length; i += 1) {
    if (!mask[i]) continue;
    queue[0] = i;
    mask[i] = 0;
    let count = 1;
    for (let j = 0; j < count; j += 1) {
      const x = queue[j] % width;
      const y = Math.floor(queue[j] / width);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
          const neighbor = ny * width + nx;
          if (!mask[neighbor]) continue;
          mask[neighbor] = 0;
          queue[count] = neighbor;
          count += 1;
        }
      }
    }
    if (count < minimum || count > size * 0.045) continue;
    const candidate = analyzeComponent(queue, count, width, height, calibration, Math.max(8, Math.sqrt(size) * 0.035));
    if (candidate) candidates.push(candidate);
  }
  candidates.sort((a, b) => b.quality - a.quality);
  const [best, alternative] = candidates;
  if (!best) return { status: "no-dart" };
  if (best.uncertain || (alternative && alternative.quality >= best.quality * 0.68)) return { status: "ambiguous" };
  return { status: "detected", point: best.point, dart: scoreCameraPoint(calibration, best.point) };
}

function sameScene(first, second, region, threshold = 24) {
  const bias = lightingShift(first, second, region);
  if (!Number.isFinite(bias) || Math.abs(bias) > 16) return false;
  const limit = Math.max(5, Math.floor(region.size * 0.00012));
  let changed = 0;
  for (let index = 0; index < region.area.length; index += 1) {
    if (region.area[index] && Math.abs(second[index] - first[index] - bias) >= threshold && ++changed > limit) return false;
  }
  return true;
}

function dartsRemoved(empty, reference, image, region) {
  if (reference === empty) return false;
  const oldBias = lightingShift(empty, reference, region);
  const newBias = lightingShift(empty, image, region);
  let removed = 0;
  let added = 0;
  for (let index = 0; index < region.area.length; index += 1) {
    if (!region.area[index]) continue;
    const before = Math.abs(reference[index] - empty[index] - oldBias);
    const after = Math.abs(image[index] - empty[index] - newBias);
    if (before >= 28 && after < 16) removed += 1;
    if (after >= 28 && before < 16) added += 1;
  }
  return removed >= Math.max(10, Math.round(region.size * 0.00017), added * 0.65);
}

const STABLE_FRAMES = 4;

export function createImpactTracker(calibration, region) {
  let empty = null;
  let reference = null;
  let previous = null;
  let stable = 0;
  let clearing = false;

  function waitForClear() {
    clearing = Boolean(empty);
    previous = null;
    stable = 0;
  }

  return {
    sample(image, canScore, useModel = false) {
      if (image.length !== region.area.length || !region.size) return { status: "scene-changed" };
      stable = previous && sameScene(previous, image, region) ? stable + 1 : 1;
      previous = image;
      if (!empty) {
        if (stable < STABLE_FRAMES) return { status: "initializing" };
        empty = reference = image;
        return { status: "ready" };
      }
      if (clearing) {
        if (stable < STABLE_FRAMES) return { status: "clearing" };
        if (!sameScene(empty, image, region)) {
          return detectDart(empty, image, calibration, region).status === "scene-changed"
            ? { status: "scene-changed" } : { status: "clearing" };
        }
        clearing = false;
        empty = reference = image;
        return { status: "ready" };
      }
      if (!canScore) return { status: "paused" };
      if (stable < STABLE_FRAMES) return { status: "motion" };
      if (sameScene(reference, image, region, useModel ? 16 : 24)) return { status: "ready" };
      if (dartsRemoved(empty, reference, image, region)) {
        waitForClear();
        return { status: "clearing" };
      }
      if (useModel) return { status: "changed" };
      const result = detectDart(reference, image, calibration, region);
      return result.status === "no-dart" ? { status: "ambiguous" } : result;
    },
    commit(image, turnEnded) {
      reference = image;
      if (turnEnded) waitForClear();
    },
    waitForClear,
  };
}
