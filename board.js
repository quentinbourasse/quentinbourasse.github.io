import { impactKey } from "./impacts.js";

const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const RINGS = [6.35, 15.9, 99, 107, 162, 170];
export const BOARD_RING_RADII = RINGS.map((radius) => radius / RINGS.at(-1));
const SIZE = 520;
const CENTER = SIZE / 2;
const SCALE = 1.25;
const STEP = Math.PI / 10;
const FULL_TURN = 2 * Math.PI;
const ZONE_RINGS = [1, 3, 1, 2];
const HEAT_COLORS = ["#654390", "#b14c8c", "#ed7654", "#ffd467"];

export function dartAtPoint(x, y) {
  const dx = x - CENTER;
  const dy = y - CENTER;
  const radius = Math.hypot(dx, dy) / SCALE;
  if (radius > RINGS[5]) return [0, 1];
  if (radius <= RINGS[0]) return [25, 2];
  if (radius <= RINGS[1]) return [25, 1];
  const angle = (Math.atan2(dx, -dy) + FULL_TURN + STEP / 2) % FULL_TURN;
  const segment = SEGMENTS[Math.floor(angle / STEP)];
  if (radius >= RINGS[4]) return [segment, 2];
  if (radius >= RINGS[2] && radius <= RINGS[3]) return [segment, 3];
  return [segment, 1];
}

export function dartAtBoardPoint([x, y]) {
  const radius = SCALE * RINGS[5];
  return dartAtPoint(CENTER + x * radius, CENTER + y * radius);
}

function slice(context, angle, inner, outer, color) {
  const start = angle - STEP / 2;
  const end = angle + STEP / 2;
  context.beginPath();
  context.arc(0, 0, outer * SCALE, start, end);
  context.arc(0, 0, inner * SCALE, end, start, true);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.stroke();
}

function circle(context, radius, color) {
  context.beginPath();
  context.arc(0, 0, radius * SCALE, 0, FULL_TURN);
  context.fillStyle = color;
  context.fill();
  context.stroke();
}

export function drawBoard(canvas, target, impacts) {
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = SIZE * ratio;
  canvas.height = SIZE * ratio;
  const context = canvas.getContext("2d");
  if (!context) return false;
  context.scale(ratio, ratio);
  context.translate(CENTER, CENTER);
  context.strokeStyle = impacts ? "#66696c" : "#84867a";
  context.lineWidth = 1;
  context.font = "bold 20px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  circle(context, 201, "#101210");
  const edges = RINGS.slice(1);
  const highest = impacts ? Math.max(0, ...Object.entries(impacts).filter(([zone]) => zone !== "M").map(([, count]) => count)) : 0;
  function colorFor(segment, ring, fallback) {
    if (!impacts) return fallback;
    const hits = impacts[impactKey(segment, ring)] ?? 0;
    return hits ? HEAT_COLORS[Math.ceil(hits / highest * HEAT_COLORS.length) - 1] : "#292d31";
  }
  SEGMENTS.forEach((segment, index) => {
    const angle = index * STEP - Math.PI / 2;
    const single = index % 2 === 0 ? "#252721" : "#e5d8b5";
    const multiple = index % 2 === 0 ? "#c94b46" : "#388664";
    const colors = [single, multiple, single, multiple];
    colors.forEach((color, ring) => slice(context, angle, edges[ring], edges[ring + 1], colorFor(segment, ZONE_RINGS[ring], color)));
    context.fillStyle = segment === target ? "#bef55b" : "#eaece5";
    context.fillText(segment, Math.cos(angle) * 230, Math.sin(angle) * 230);
  });
  circle(context, RINGS[1], colorFor(25, 1, "#388664"));
  circle(context, RINGS[0], colorFor(25, 2, "#c94b46"));
  if (target === 25) {
    context.strokeStyle = "#bef55b";
    context.lineWidth = 3;
    context.beginPath();
    context.arc(0, 0, RINGS[1] * SCALE + 2, 0, FULL_TURN);
    context.stroke();
  }
  return true;
}

export function dartFromClick(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * SIZE / rect.width;
  const y = (event.clientY - rect.top) * SIZE / rect.height;
  return dartAtPoint(x, y);
}
