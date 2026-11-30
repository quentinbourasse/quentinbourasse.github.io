const ASSETS = new URL("./announcer-en/", import.meta.url);
const RECORDING_RATE = 24_000;

export function englishClipKeys(message, index) {
  const words = message.toLowerCase().replace(/[^a-z0-9-]+/g, " ").trim().split(" ");
  const keys = [];
  for (let start = 0; start < words.length;) {
    let end = words.length;
    let key = words.slice(start, end).join(" ");
    while (end > start && !Object.hasOwn(index, key)) {
      end -= 1;
      key = words.slice(start, end).join(" ");
    }
    if (end === start) return null;
    keys.push(key);
    start = end;
  }
  return keys;
}

async function loadFile(filename) {
  const response = await fetch(new URL(filename, ASSETS));
  if (!response.ok) throw new Error("English announcement file unavailable");
  return response;
}

export function createEnglishAudio(report) {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  let context;
  let recording;
  let decoded;
  const sources = new Set();
  let revision = 0;
  const unavailable = "La voix anglaise n’a pas pu être lue. Réessaie avec « Tester le 180 ».";

  function prepare() {
    if (!context) {
      try {
        context = new Context({ sampleRate: RECORDING_RATE });
      } catch {
        context = new Context();
      }
    }
    const ready = context.state === "running" ? Promise.resolve() : context.resume();
    recording ??= Promise.all([
      loadFile("index.json").then((response) => response.json()),
      loadFile("scores.mp3").then((response) => response.arrayBuffer()).then((data) => context.decodeAudioData(data)),
    ]).then(([index, audio]) => {
      decoded = { index, audio };
      return decoded;
    }).catch((error) => {
      recording = undefined;
      throw error;
    });
    return Promise.all([recording, ready]).then(([pack]) => pack);
  }

  function stop() {
    revision += 1;
    for (const source of sources) source.stop();
    sources.clear();
  }

  return {
    supported: Boolean(Context),
    prepare() {
      if (!Context) return;
      try {
        void prepare().catch(() => {});
      } catch {
        // The preview reports failures if audio cannot start on a later interaction.
      }
    },
    stop,
    async say(message) {
      const request = revision;
      try {
        if (!decoded) report("Chargement de la voix anglaise…");
        const { index, audio } = await prepare();
        if (request !== revision) return;
        const keys = englishClipKeys(message, index);
        if (!keys || context.state !== "running") throw new Error("English announcement unavailable");
        report("");
        let time = context.currentTime + 0.025;
        for (const key of keys) {
          const [offset, duration] = index[key];
          const source = context.createBufferSource();
          source.buffer = audio;
          source.connect(context.destination);
          source.onended = () => {
            sources.delete(source);
            source.disconnect();
          };
          source.start(time, offset, duration);
          sources.add(source);
          time += duration;
        }
      } catch {
        if (request === revision) report(unavailable);
      }
    },
  };
}
