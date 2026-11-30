const LOCALES = { fr: "fr-FR", en: "en-GB" };
const SMALL_ENGLISH_NUMBERS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const ENGLISH_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ENGLISH_NOTES = {
  "Sortie réussie": "Checkout!",
  "Score divisé par deux": "Score halved.",
  "Éliminé": "Eliminated.",
};

function englishNumber(value) {
  if (value < 0) return "minus " + englishNumber(-value);
  if (value < 20) return SMALL_ENGLISH_NUMBERS[value];
  if (value < 100) {
    const units = value % 10;
    return ENGLISH_TENS[Math.floor(value / 10)] + (units ? "-" + SMALL_ENGLISH_NUMBERS[units] : "");
  }
  if (value < 1000) {
    const remainder = value % 100;
    return SMALL_ENGLISH_NUMBERS[Math.floor(value / 100)] + " hundred" + (remainder ? " and " + englishNumber(remainder) : "");
  }
  return String(value);
}

function capitalized(text) {
  return text[0].toUpperCase() + text.slice(1);
}

function englishAnnouncement(turn, family, mode) {
  const amount = (value, unit) => englishNumber(value) + " " + unit + (Math.abs(value) === 1 ? "" : "s");
  const change = turn.change ?? 0;
  const marks = turn.marks ?? 0;
  if (turn.bust) return "Bust. No score!";
  if (turn.note === "Shanghai") return "Shanghai! " + capitalized(amount(change, "point")) + ".";
  if (family === "clock") return capitalized(amount(change, "target")) + " hit.";
  if (mode === "baseball") return capitalized(amount(change, "run")) + "!";
  if (mode === "killer") return capitalized(englishNumber(change)) + (change === 1 ? " life taken." : " lives taken.");
  if (mode === "knockout") return marks ? "Target hit!" : "Target missed.";
  if (mode === "morpion") return change ? "Square won!" : "Square missed.";
  if (mode === "prisoner") return capitalized(amount(change, "capture")) + ", " + amount(marks, "release") + ".";
  if (marks && (family === "cricket" || !change)) {
    const points = change ? amount(change, "point") + " and " : "";
    return capitalized(points + amount(marks, "mark")) + ".";
  }
  const score = change ? capitalized(englishNumber(change)) + "!" : "No score!";
  const note = ENGLISH_NOTES[turn.note];
  return note ? score + " " + note : score;
}

export function visitAnnouncement(turn, family, mode, language = "fr") {
  if (language === "en") return englishAnnouncement(turn, family, mode);
  if (turn.bust) return "Volée annulée. Zéro point.";
  if (turn.note === "Shanghai") return "Shanghai ! " + turn.change + " points.";
  if (turn.change === 180) return "Cent quatre-vingts !";
  const quantity = (value, unit) => value + " " + unit + (Math.abs(value) > 1 ? "s" : "");
  if (family === "clock") return turn.change + (turn.change === 1 ? " cible validée." : " cibles validées.");
  if (mode === "baseball") return quantity(turn.change, "course") + ".";
  if (mode === "killer") return quantity(turn.change, "vie retirée").replace(" vie retirées", " vies retirées") + ".";
  if (mode === "knockout") return (turn.note || "Cible manquée") + ".";
  if (mode === "morpion") return turn.change ? "Case gagnée." : "Case manquée.";
  if (mode === "prisoner") return quantity(turn.change, "capture") + ", " + quantity(turn.marks, "libération") + ".";
  if (turn.marks && (family === "cricket" || !turn.change)) {
    const points = turn.change ? quantity(turn.change, "point") + " et " : "";
    return points + quantity(turn.marks, "marque") + ".";
  }
  const score = quantity(turn.change, "point") + (turn.note ? "." : " !");
  return turn.note ? score + " " + turn.note + "." : score;
}

export function speechPlan(message, language) {
  const isMaximum = message.startsWith("One hundred and eighty!");
  const call = language === "en" ? message.match(/^((?:\w+ )?\w+ hundred and) ([\w-]+!)(?: (.+))?$/i) : null;
  if (call) {
    const segments = [
      { text: call[1], rate: 1.03, pitch: 0.91, volume: 0.92 },
      { text: call[2], rate: isMaximum ? 0.68 : 0.86, pitch: isMaximum ? 1.24 : 1.12, volume: 1 },
    ];
    if (call[3]) segments.push({ text: call[3], rate: 0.96, pitch: 1, volume: 0.94 });
    return segments;
  }
  const frenchMaximum = message === "Cent quatre-vingts !";
  if (frenchMaximum) return [{ text: message, rate: 0.77, pitch: 1.16, volume: 1 }];
  const emphatic = message.endsWith("!");
  return [{ text: message, rate: emphatic ? 0.87 : 0.96, pitch: emphatic ? 1.1 : 1, volume: 1 }];
}

export function createAnnouncer(report = () => {}) {
  const synthesis = window.speechSynthesis;
  const supported = Boolean(synthesis && window.SpeechSynthesisUtterance);
  const unavailable = "La voix n’a pas pu lire l’annonce. Vérifie les voix installées ou réessaie avec « Tester le 180 ».";
  return {
    supported,
    stop() {
      if (supported) synthesis.cancel();
      report("");
    },
    say(message, language = "fr") {
      if (!supported) return;
      report("");
      try {
        synthesis.cancel();
        const lang = language === "en" ? "en" : "fr";
        const locale = LOCALES[lang];
        const voices = synthesis.getVoices().filter((voice) => voice.lang.toLowerCase().split("-")[0] === lang);
        const preferred = (voice) => voice.lang.toLowerCase() === locale.toLowerCase();
        const voice = voices.find((entry) => entry.localService && preferred(entry))
          ?? voices.find((entry) => entry.localService) ?? voices.find(preferred) ?? voices[0];
        for (const { text, rate, pitch, volume } of speechPlan(message, lang)) {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = voice?.lang ?? locale;
          utterance.rate = rate;
          utterance.pitch = pitch;
          utterance.volume = volume;
          if (voice) utterance.voice = voice;
          utterance.onerror = (event) => {
            if (event.error !== "canceled" && event.error !== "interrupted") report(unavailable);
          };
          synthesis.speak(utterance);
        }
      } catch {
        report(unavailable);
      }
    },
  };
}
