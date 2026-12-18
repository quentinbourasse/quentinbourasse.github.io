import { loadAndCompile, loadLiteRt, Tensor } from "./litert.js";
import { decodeKeypoints, MODEL_SIZE } from "./keypoints.js";

const size = MODEL_SIZE;
const input = new Float32Array(size * size * 3);

async function loadModel() {
  await loadLiteRt(new URL("./", import.meta.url).href);
  const front = new URL(import.meta.url).searchParams.get("model") === "d1";
  const file = front ? "./deepdarts-d1.tflite" : "./deepdarts-d2.tflite";
  return loadAndCompile(new URL(file, import.meta.url), { accelerator: "wasm" });
}

const modelPromise = loadModel();
modelPromise.then(() => self.postMessage({ ready: true }), (error) => self.postMessage({ error: String(error) }));

self.onmessage = async ({ data: { id, rgba } }) => {
  let tensor;
  let outputs = [];
  try {
    const model = await modelPromise;
    for (let pixel = 0, index = 0; pixel < rgba.length; pixel += 4, index += 3) {
      input[index] = rgba[pixel] / 255;
      input[index + 1] = rgba[pixel + 1] / 255;
      input[index + 2] = rgba[pixel + 2] / 255;
    }
    tensor = new Tensor(input, [1, size, size, 3]);
    outputs = await model.run(tensor);
    const heads = await Promise.all(outputs.map(async (output) => ({ shape: output.shape, data: await output.data() })));
    self.postMessage({ id, result: decodeKeypoints(heads) });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  } finally {
    tensor?.delete();
    for (const output of outputs) output.delete();
  }
};
