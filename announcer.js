import { createEnglishAudio } from "./english-audio.js";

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

export function englishNumber(value) {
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

export function createAnnouncer(report = () => {}) {
  const synthesis = window.speechSynthesis;
  const frenchSupported = Boolean(synthesis && window.SpeechSynthesisUtterance);
  const english = createEnglishAudio(report);
  const unavailable = "La voix n’a pas pu lire l’annonce. Vérifie les voix installées ou réessaie avec « Tester le 180 ».";

  function stop() {
    english.stop();
    if (frenchSupported) synthesis.cancel();
    report("");
  }

  return {
    supported: frenchSupported || english.supported,
    frenchSupported,
    englishSupported: english.supported,
    prepareEnglish: english.prepare,
    stop,
    say(message, language = "fr") {
      stop();
      if (language === "en") {
        void english.say(message);
        return;
      }
      if (!frenchSupported) {
        report(unavailable);
        return;
      }
      try {
        const voices = synthesis.getVoices().filter((voice) => /^fr\b/i.test(voice.lang));
        const preferred = (voice) => voice.lang.toLowerCase() === "fr-fr";
        const voice = voices.find((entry) => entry.localService && preferred(entry))
          ?? voices.find((entry) => entry.localService) ?? voices.find(preferred) ?? voices[0];
        const utterance = new SpeechSynthesisUtterance(message);
        const maximum = message === "Cent quatre-vingts !";
        utterance.lang = voice?.lang ?? "fr-FR";
        utterance.rate = maximum ? 0.77 : message.endsWith("!") ? 0.87 : 0.96;
        utterance.pitch = maximum ? 1.16 : message.endsWith("!") ? 1.1 : 1;
        if (voice) utterance.voice = voice;
        utterance.onerror = (event) => {
          if (event.error !== "canceled" && event.error !== "interrupted") report(unavailable);
        };
        synthesis.speak(utterance);
      } catch {
        report(unavailable);
      }
    },
  };
}
