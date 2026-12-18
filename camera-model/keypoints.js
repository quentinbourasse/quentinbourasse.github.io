export const MODEL_SIZE = 800;
const CLASSES = 5;
const VALUES = 5 + CLASSES;
const TIP_THRESHOLD = 0.30;
const WIRE_THRESHOLD = 0.45;

export function decodeKeypoints(heads) {
  const candidates = Array.from({ length: CLASSES }, () => []);
  for (const { shape, data } of heads) {
    const [, height, width] = shape;
    if (![25, 50].includes(height) || width !== height || data.length !== height * width * 3 * VALUES) {
      throw new Error("Unexpected DeepDarts output shape: " + shape.join(" × "));
    }
    for (let offset = 0; offset < data.length; offset += VALUES) {
      // The exported Keras model already decodes the grid offsets and applies sigmoid.
      const objectness = data[offset + 4];
      if (objectness < TIP_THRESHOLD) continue;
      const point = [data[offset], data[offset + 1]];
      for (let label = 0; label < CLASSES; label += 1) {
        const confidence = objectness * data[offset + 5 + label];
        if (confidence >= (label === 0 ? TIP_THRESHOLD : WIRE_THRESHOLD)) {
          candidates[label].push({ point, confidence });
        }
      }
    }
  }
  for (const group of candidates) group.sort((a, b) => b.confidence - a.confidence);
  const [tips, ...wires] = candidates;
  const distinct = [];
  for (const candidate of tips) {
    if (distinct.some(({ point }) => Math.hypot(point[0] - candidate.point[0], point[1] - candidate.point[1]) < 0.014)) continue;
    distinct.push(candidate);
    if (distinct.length === 4) break;
  }
  return { tips: distinct, anchors: wires.map(([point]) => point ?? null) };
}
