import {
  checkout, CLOCK_RINGS, CRICKET_SCORING, CRICKET_TARGETS, createGame,
  cricketScoring, dartLabel, evaluateGame, MODES, STARTING_SCORE,
} from "./game.js";
import {
  decodeBackup, decodeProfile, emptyProfile, encodeBackup, mergeHistory, saveGame, STORAGE_KEY,
} from "./storage.js";
import { dartFromClick, drawBoard } from "./board.js";

const $ = (id) => document.getElementById(id);
const setup = $("setup");
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const numberFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const marksSymbols = ["·", "/", "×", "✓"];
const routes = { "#partie": "game", "#historique": "history", "#regles": "rules" };
const views = ["home", "game", "history", "rules"];
const staleEdit = "La partie a changé dans un autre onglet. Vérifiez le score avant de continuer.";
const historyPageSize = 25;
let profile = emptyProfile();
let state = null;
let rawProfile = null;
let storageStatus = "";
let unsaved = false;
let multiplier = 1;
let setupNames = [];
let setupScores = [];
let setupGame = null;
let view = "home";
let externalRevision = 0;
let historyShown = historyPageSize;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function button(label, className, onClick) {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function announce(message) {
  $("announcement").textContent = message;
}

function loadProfile(raw) {
  rawProfile = raw;
  const { profile: restored, damaged } = decodeProfile(raw);
  profile = restored;
  state = profile.game ? evaluateGame(profile.game) : null;
  storageStatus = damaged ? "Une partie des données locales est illisible. Les éléments récupérables ont été chargés." : "";
  unsaved = false;
}

function renderStorage() {
  $("storage-notice").textContent = storageStatus;
  $("storage-notice").hidden = !storageStatus;
  $("local-label").textContent = unsaved ? "Sans sauvegarde" : "Jeu local";
  $("local-label").parentElement.classList.toggle("unavailable", unsaved);
  $("footer-storage").textContent = unsaved ? "Sauvegarde locale indisponible" : "Parties enregistrées dans ce navigateur";
}

function syncBeforeEdit() {
  let latest;
  try {
    latest = localStorage.getItem(STORAGE_KEY);
  } catch {
    return true;
  }
  if (latest === rawProfile) return true;
  applyExternalProfile(latest);
  storageStatus = staleEdit;
  renderStorage();
  return false;
}

function editProfile(edit) {
  const revision = externalRevision;
  const apply = () => {
    if (revision !== externalRevision) {
      storageStatus = staleEdit;
      renderStorage();
    } else if (syncBeforeEdit()) {
      edit();
    }
  };
  if (!navigator.locks) {
    apply();
    return;
  }
  navigator.locks.request(STORAGE_KEY, apply).catch(() => {
    storageStatus = "L’action a échoué. Vérifiez le score avant de réessayer.";
    renderStorage();
  });
}

function persist(next, nextState) {
  profile = next;
  state = nextState;
  try {
    const serialized = JSON.stringify(profile);
    localStorage.setItem(STORAGE_KEY, serialized);
    rawProfile = serialized;
    unsaved = false;
    storageStatus = "";
  } catch {
    unsaved = true;
    storageStatus = "Sauvegarde indisponible. La partie reste jouable, mais fermer cette page peut faire perdre vos changements.";
  }
  renderStorage();
}

function renderRoute(moveFocus = false) {
  const hash = window.location.hash;
  view = Object.hasOwn(routes, hash) ? routes[hash] : "home";
  if (view === "game" && !profile.game) view = "home";
  for (const name of views) $(name + "-view").hidden = name !== view;
  for (const link of document.querySelectorAll("[data-nav]")) {
    const active = link.dataset.nav === view || (link.dataset.nav === "play" && ["home", "game"].includes(view));
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (view === "home") renderHome();
  if (view === "game") renderGame();
  if (view === "history") renderHistory();

  if (hash === "#modes") {
    $("modes").scrollIntoView();
    if (moveFocus) $("mode-title").focus({ preventScroll: true });
  } else if (moveFocus && hash !== "#main") {
    window.scrollTo(0, 0);
    $(view === "home" ? "hero-title" : view + "-title").focus({ preventScroll: true });
  }
}

function navigateToGame() {
  if (window.location.hash === "#partie") renderRoute(true);
  else window.location.hash = "partie";
}

function renderHome() {
  const quick = $("quick-start");
  const resumable = profile.game && !state.winners.length;
  $("quick-start-label").textContent = resumable ? "Reprendre la partie" : "Lancer un 501";
  quick.dataset.resume = String(Boolean(resumable));
  renderHistoryList($("recent-games"), profile.history.slice(0, 3), false);
}

function renderPlayerFields() {
  for (const input of $("player-fields").querySelectorAll("[data-player-name]")) {
    setupNames[Number(input.dataset.index)] = input.value;
  }
  for (const input of $("player-fields").querySelectorAll("[data-start-score]")) {
    setupScores[Number(input.dataset.index)] = input.value;
  }
  const mode = $("setup-mode").value;
  const handicap = MODES[mode].family === "x01" && $("handicap").checked;
  const count = Number($("player-count").value);
  const fields = Array.from({ length: count }, (_, index) => {
    const field = element("div", "player-field");
    const label = element("label", "", "Nom du joueur " + (index + 1));
    const input = element("input");
    input.type = "text";
    input.autocomplete = "off";
    input.maxLength = 24;
    input.placeholder = "Joueur " + (index + 1);
    input.value = setupNames[index] || "";
    input.dataset.index = index;
    input.dataset.playerName = "";
    label.append(input);
    field.append(label);
    if (handicap) {
      const scoreLabel = element("label", "", "Départ du joueur " + (index + 1));
      const score = element("input");
      score.type = "number";
      score.inputMode = "numeric";
      score.min = STARTING_SCORE.min;
      score.max = STARTING_SCORE.max;
      score.step = 1;
      score.placeholder = mode;
      score.value = setupScores[index] ?? "";
      score.dataset.index = index;
      score.dataset.startScore = "";
      score.setAttribute("aria-describedby", "handicap-help");
      scoreLabel.append(score);
      field.append(scoreLabel);
    }
    return field;
  });
  $("player-fields").replaceChildren(...fields);
  $("handicap-help").hidden = !handicap;
}

function renderSetupOptions() {
  const family = MODES[$("setup-mode").value].family;
  $("x01-options").hidden = family !== "x01";
  $("cricket-field").hidden = family !== "cricket";
  $("clock-field").hidden = family !== "clock";
  $("rounds-field").hidden = family !== "free";
  $("setup-rounds").disabled = family !== "free";
  const solo = Number($("player-count").value) < 2;
  const cricket = $("cricket-scoring");
  cricket.querySelector('[value="cutthroat"]').disabled = solo;
  if (solo && cricket.value === "cutthroat") cricket.value = "standard";
  $("cricket-help").textContent = {
    standard: "Les marques en trop vous rapportent des points.",
    none: "La première personne à fermer toutes les cibles gagne.",
    cutthroat: "Les points de pénalité vont aux adversaires encore ouverts. Le plus petit total l’emporte.",
  }[cricket.value];
  $("clock-help").textContent = $("clock-ring").value === "double"
    ? "Terminez sur le bull à 50." : "Les bulls à 25 et à 50 sont valides à la dernière étape.";
}

function openSetup(mode, config = profile.game?.config) {
  setupGame = profile.game;
  setupNames = config ? [...config.names] : [];
  setupScores = config?.mode === mode && config.startingScores ? [...config.startingScores] : [];
  $("player-fields").replaceChildren();
  $("setup-mode").value = mode;
  $("player-count").value = config?.names.length ?? (mode === "clock" || mode === "free" ? 1 : 2);
  $("double-out").checked = config && MODES[config.mode].family === "x01" ? config.doubleOut : mode !== "301";
  $("handicap").checked = setupScores.length > 0;
  $("cricket-scoring").value = config ? cricketScoring(config) : "standard";
  $("clock-ring").value = config?.clockRing ?? "any";
  $("setup-rounds").value = config?.rounds ?? 10;
  const replacing = profile.game && profile.game.actions.length > 0 && !state.winners.length;
  $("replace-note").hidden = !replacing;
  $("start-game").firstChild.textContent = replacing ? "Remplacer et démarrer " : "Démarrer ";
  renderSetupOptions();
  renderPlayerFields();
  setup.showModal();
}

function scoreboardValue(player, config) {
  if (state.family === "cricket" && cricketScoring(config) === "none") {
    return player.marks.filter((marks) => marks === 3).length + " / 7";
  }
  if (state.family !== "clock") return player.value;
  if (player.value === 22) return "✓";
  return player.value === 21 ? "Bull" : player.value;
}

function renderScoreboard() {
  const { config } = profile.game;
  const list = element("ul", "players-list");
  state.players.forEach((player, index) => {
    const active = state.current === index && !state.winners.length;
    const winner = state.winners.includes(index);
    const row = element("li", "player-score" + (active ? " active" : "") + (winner ? " winner" : ""));
    const info = element("div");
    info.append(element("div", "player-name", player.name));
    let label = active ? "À jouer" : winner ? "Victoire" : "Joueur " + (index + 1);
    if (config.startingScores) label += " · Départ " + config.startingScores[index];
    info.append(element("small", "", label));
    row.append(info, element("strong", "player-value", scoreboardValue(player, config)));
    if (state.family === "cricket") {
      const marks = element("div", "cricket-marks");
      for (const [markIndex, count] of player.marks.entries()) {
        const target = CRICKET_TARGETS[markIndex];
        const title = target === 25 ? "Bull" : target;
        const tile = element("span", "cricket-mark" + (count === 3 ? " closed" : ""));
        tile.append(element("span", "", title));
        const value = element("b", "", marksSymbols[count]);
        value.setAttribute("aria-hidden", "true");
        tile.append(value, element("span", "sr-only", count + " sur 3"));
        marks.append(tile);
      }
      row.append(marks);
    }
    list.append(row);
  });
  $("scoreboard").replaceChildren(list);
}

function renderJournal() {
  const cutthroat = cricketScoring(profile.game.config) === "cutthroat";
  const rows = state.journal.slice(-5).reverse().map((turn) => {
    const row = element("li", "journal-row");
    const darts = turn.darts.map(dartLabel).join(" · ") || "Tour passé";
    let result = turn.bust ? "Annulée" : String(turn.change) + " pts";
    if (state.family === "clock") result = "+" + turn.change + " cible(s)";
    if (state.family === "cricket") {
      result = turn.marks + " marque(s)";
      if (turn.change) result += " · +" + turn.change + (cutthroat ? " pts distribués" : " pts");
    }
    row.append(
      element("span", "", state.players[turn.playerIndex].name),
      element("span", "journal-darts", darts),
      element("strong", turn.bust ? "bust" : "", result),
    );
    return row;
  });
  $("journal-list").replaceChildren(...(rows.length ? rows : [element("li", "empty-journal", "Aucune volée terminée.")]));
}

function initKeypad() {
  const multipliers = element("div", "segmented multiplier-toggle");
  multipliers.setAttribute("role", "group");
  multipliers.setAttribute("aria-label", "Multiplicateur du lancer");
  for (const [index, label] of ["Simple", "Double", "Triple"].entries()) {
    const key = button(label, "", () => {
      multiplier = index + 1;
      renderMultiplier();
    });
    key.dataset.multiplier = index + 1;
    multipliers.append(key);
  }
  const numbers = element("div", "number-grid");
  for (let number = 1; number <= 20; number += 1) {
    const key = button(String(number), "score-key", () => record([number, multiplier]));
    key.dataset.segment = number;
    numbers.append(key);
  }
  $("keypad").append(multipliers, numbers);
  for (const [label, dart] of [["Bull 25", [25, 1]], ["Bull 50", [25, 2]], ["Manqué", [0, 1]]]) {
    $("special-keys").append(button(label, "score-key", () => record(dart)));
  }
}

function renderMultiplier() {
  const labels = ["Simple", "Double", "Triple"];
  for (const key of $("keypad").querySelectorAll("[data-multiplier]")) {
    key.setAttribute("aria-pressed", String(Number(key.dataset.multiplier) === multiplier));
  }
  for (const key of $("keypad").querySelectorAll("[data-segment]")) {
    key.setAttribute("aria-label", labels[multiplier - 1] + " " + key.dataset.segment);
  }
}

function renderEntry(target) {
  let useBoard = profile.entry === "board";
  if (useBoard && !drawBoard($("board"), target)) useBoard = false;
  $("keypad").hidden = useBoard;
  $("board-entry").hidden = !useBoard;
  for (const key of $("entry-toggle").querySelectorAll("button")) {
    key.setAttribute("aria-pressed", String((key.dataset.entry === "board") === useBoard));
  }
  for (const key of $("keypad").querySelectorAll("[data-segment]")) {
    key.classList.toggle("target", Number(key.dataset.segment) === target);
  }
  for (const key of $("special-keys").querySelectorAll("button")) {
    key.classList.toggle("target", target === 25 && key.textContent.startsWith("Bull"));
  }
  renderMultiplier();
}

function gameSettings(config) {
  const family = MODES[config.mode].family;
  if (family === "x01") {
    const finish = config.doubleOut ? "Double de finition" : "Finition libre";
    return config.startingScores ? finish + " · Handicap" : finish;
  }
  if (family === "cricket") return CRICKET_SCORING[cricketScoring(config)];
  if (family === "free") return config.rounds + (config.rounds === 1 ? " tour par joueur" : " tours par joueur");
  return CLOCK_RINGS[config.clockRing ?? "any"];
}

function summaryLabel(family, player) {
  if (family === "cricket") return player.points + " marques";
  if (family === "clock") return Math.min(player.value - 1, 21) + " / 21 cibles";
  return (family === "x01" ? player.points : player.value) + " points";
}

function renderGame() {
  const { config, actions } = profile.game;
  const ended = state.winners.length > 0;
  const player = state.players[state.current];
  $("game-title").textContent = MODES[config.mode].title;
  $("game-subtitle").textContent = gameSettings(config);
  $("game-result").hidden = !ended;
  $("end-stats").hidden = !ended;
  $("live-entry").hidden = ended;
  $("pass").hidden = ended;
  $("entry-panel").setAttribute("aria-labelledby", ended ? "winner-title" : "turn-title");
  $("undo").disabled = !actions.length;
  renderScoreboard();
  renderJournal();
  if (ended) {
    const names = state.winners.map((index) => state.players[index].name);
    $("winner-title").textContent = names.length > 1 ? "Égalité · " + names.join(", ") : names[0] + " remporte la partie";
    $("winner-detail").textContent = summaryLabel(state.family, state.players[state.winners[0]]);
    $("end-stats-grid").replaceChildren(...resultStats(config, state.players, state.winners));
    return;
  }

  $("turn-title").textContent = player.name;
  $("turn-round").textContent = state.family === "free" ? "TOUR " + state.round + " / " + config.rounds : "TOUR " + state.round;
  const slots = Array.from({ length: 3 }, (_, index) => {
    const dart = state.darts[index];
    const slot = element("li", dart ? "filled" : "", dart ? dartLabel(dart) : "–");
    slot.setAttribute("aria-label", "Fléchette " + (index + 1) + " · " + (dart ? dartLabel(dart) : "À jouer"));
    return slot;
  });
  $("turn-slots").replaceChildren(...slots);
  let target;
  let hint = "Total · " + player.value + " points";
  if (state.family === "clock") {
    target = player.value === 21 ? 25 : player.value;
    const ring = config.clockRing ?? "any";
    const prefix = { any: "", double: "Double ", triple: "Triple " }[ring];
    const label = target === 25 ? (ring === "double" ? "Bull 50" : "Bull 25 ou 50") : prefix + target;
    hint = "Cible à toucher · " + label;
  } else if (state.family === "x01") {
    const route = checkout(player.value, 3 - state.darts.length, config.doubleOut);
    hint = route.length ? "Finition possible · " + route.map(dartLabel).join(" → ") : "Points restants · " + player.value;
  } else if (state.family === "cricket") {
    hint = player.marks.filter((marks) => marks === 3).length + " / 7 cibles fermées";
    const scoring = cricketScoring(config);
    if (scoring !== "none") hint += " · " + player.value + (scoring === "cutthroat" ? " pts de pénalité" : " points");
  }
  $("turn-hint").textContent = hint;
  const lastTurn = state.journal.at(-1);
  const justBusted = !state.darts.length && lastTurn?.bust;
  $("bust-notice").hidden = !justBusted;
  $("bust-notice").textContent = justBusted ? "Volée de " + state.players[lastTurn.playerIndex].name + " annulée." : "";
  renderEntry(target);
}

function record(dart) {
  multiplier = 1;
  renderMultiplier();
  editProfile(() => recordDart(dart));
}

function recordDart(dart) {
  if (!profile.game || state.winners.length) return;
  const previous = state.current;
  const turnsBefore = state.journal.length;
  const game = { ...profile.game, actions: [...profile.game.actions, dart] };
  const next = evaluateGame(game);
  persist(saveGame(profile, game, next, Date.now()), next);
  renderGame();
  if (next.winners.length) {
    $("winner-title").focus();
    return;
  }
  const lastTurn = next.journal.at(-1);
  const message = dart === null ? "Tour passé" : dartLabel(dart);
  const endedTurn = next.journal.length > turnsBefore;
  if (endedTurn && lastTurn.bust) {
    announce("Volée annulée. Au tour de " + next.players[next.current].name + ".");
  } else if (endedTurn || previous !== next.current) {
    announce(message + ". Au tour de " + next.players[next.current].name + ".");
  } else {
    announce(message + " · Fléchette " + next.darts.length + " sur 3.");
  }
}

function renderHistoryList(container, results, filtered) {
  if (!results.length) {
    const empty = element("div", "empty-history");
    const icon = element("span", "", "◷");
    icon.setAttribute("aria-hidden", "true");
    empty.append(icon, document.createTextNode(filtered ? "Aucun résultat pour ce mode." : "Aucune partie terminée pour le moment."));
    container.replaceChildren(empty);
    return;
  }
  const rows = results.map((result) => {
    const row = button("", "history-row", () => openResult(result));
    const names = result.winners.map((index) => result.config.names[index]);
    const time = element("time", "", dateFormat.format(result.endedAt));
    time.dateTime = new Date(result.endedAt).toISOString();
    row.append(element("strong", "", MODES[result.config.mode].title), element("span", "", names.join(", ")), time);
    return row;
  });
  container.replaceChildren(...rows);
}

function renderHistory() {
  const hasResults = profile.history.length > 0;
  $("history-export").disabled = !hasResults;
  if (!hasResults) $("history-filter").value = "";
  const mode = $("history-filter").value;
  $("history-filter-field").hidden = !hasResults;
  const results = mode ? profile.history.filter((result) => result.config.mode === mode) : profile.history;
  renderHistoryList($("history-games"), results.slice(0, historyShown), Boolean(mode));
  $("history-more").hidden = results.length <= historyShown;
}

function resultStats(config, players, winners) {
  const family = MODES[config.mode].family;
  return players.map((player, index) => {
    const winner = winners.includes(index);
    const card = element("article", winner ? "result-stat winner-stat" : "result-stat");
    card.append(element("h3", "", config.names[index] + (winner ? " · Victoire" : "")));
    const metrics = [["Fléchettes lancées", player.darts]];
    if (player.turns !== undefined) metrics.push(["Tours comptés", player.turns]);
    const average = player.darts ? numberFormat.format(player.points * 3 / player.darts) : "—";
    if (family === "x01" || family === "free") {
      if (family === "x01") {
        metrics.push(["Score de départ", config.startingScores?.[index] ?? Number(config.mode)]);
        metrics.push(["Points restants", player.value]);
      }
      metrics.push(["Points marqués", player.points], ["Moyenne par 3 fléchettes", average], ["Meilleure volée", player.best + " pts"]);
    } else if (family === "cricket") {
      const scoring = cricketScoring(config);
      if (scoring !== "none") metrics.push([scoring === "cutthroat" ? "Points de pénalité" : "Points marqués", player.value]);
      const closed = player.closedTargets ?? player.marks?.filter((mark) => mark === 3).length;
      if (closed !== undefined) metrics.push(["Cibles fermées", closed + " / 7"]);
      metrics.push(["Marques validées", player.points], ["Marques par 3 fléchettes", average]);
      if (player.turns !== undefined) metrics.push(["Meilleure volée", player.best + " marque(s)"]);
    } else {
      const hit = Math.min(player.value - 1, 21);
      const accuracy = player.darts ? numberFormat.format(100 * hit / player.darts) + " %" : "—";
      metrics.push(["Cibles validées", hit + " / 21"], ["Précision", accuracy]);
      if (player.turns !== undefined) metrics.push(["Meilleure volée", player.best + " cible(s)"]);
    }
    const list = element("dl", "result-metrics");
    for (const [label, value] of metrics) {
      const metric = element("div");
      metric.append(element("dt", "", label), element("dd", "", value));
      list.append(metric);
    }
    card.append(list);
    return card;
  });
}

function openResult(result) {
  const { config, players, winners } = result;
  $("details-title").textContent = MODES[config.mode].title + " · Résultat";
  const replay = button("Rejouer ce mode", "button primary", () => {
    $("details").close();
    openSetup(config.mode, config);
  });
  $("details-content").replaceChildren(
    element("p", "turn-hint", dateFormat.format(result.endedAt) + " · " + gameSettings(config)),
    ...resultStats(config, players, winners),
    replay,
  );
  $("details").showModal();
}

function historyFeedback(message) {
  $("history-feedback").textContent = message;
  $("history-feedback").hidden = false;
}

function exportHistory() {
  const blob = new Blob([encodeBackup(profile.history)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = "darts-master-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function importHistory(event) {
  const input = event.currentTarget;
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  let imported;
  try {
    imported = decodeBackup(await file.text());
  } catch {
    historyFeedback("Ce fichier n’est pas une sauvegarde Darts Master valide.");
    return;
  }
  editProfile(() => {
    const unfinished = profile.game && !state.winners.length ? profile.game.id : undefined;
    const history = mergeHistory(profile.history, imported, unfinished);
    const count = history.length - profile.history.length;
    if (!count) {
      historyFeedback("Aucune nouvelle partie à importer.");
      return;
    }
    persist({ ...profile, history }, state);
    renderHistory();
    historyFeedback(unsaved ? "Sauvegarde chargée en mémoire. Exportez-la avant de fermer cette page."
      : count + (count === 1 ? " partie importée." : " parties importées."));
  });
}

function showProtectedStorage() {
  const protect = $("history-protect");
  protect.textContent = "Stockage local protégé";
  protect.disabled = true;
}

async function protectStorage() {
  const protect = $("history-protect");
  protect.disabled = true;
  try {
    if (await navigator.storage.persist()) {
      showProtectedStorage();
      historyFeedback("Le navigateur a accordé le stockage persistant.");
      return;
    }
  } catch {
    // The user can still export a backup when persistent storage is unavailable.
  }
  protect.disabled = false;
  historyFeedback("Le navigateur n’a pas accordé la protection. Vous pouvez exporter une sauvegarde.");
}

document.querySelectorAll("[data-setup]").forEach((trigger) => {
  trigger.addEventListener("click", () => {
    if (trigger.dataset.resume === "true") navigateToGame();
    else openSetup(trigger.dataset.setup);
  });
});
document.querySelectorAll("[data-close]").forEach((trigger) => {
  trigger.addEventListener("click", () => $(trigger.dataset.close).close());
});
$("skip-link").addEventListener("click", (event) => {
  event.preventDefault();
  $("main").focus();
});
$("new-game").addEventListener("click", () => openSetup(profile.game.config.mode));
$("rematch").addEventListener("click", () => openSetup(profile.game.config.mode));
for (const id of ["setup-mode", "player-count"]) {
  $(id).addEventListener("change", () => {
    renderSetupOptions();
    renderPlayerFields();
  });
}
$("handicap").addEventListener("change", renderPlayerFields);
$("cricket-scoring").addEventListener("change", renderSetupOptions);
$("clock-ring").addEventListener("change", renderSetupOptions);
$("setup-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const fields = $("player-fields");
  const names = [...fields.querySelectorAll("[data-player-name]")]
    .map((input, index) => input.value.trim() || "Joueur " + (index + 1));
  const mode = $("setup-mode").value;
  const config = {
    names,
    mode,
    doubleOut: $("double-out").checked,
    cricketScoring: mode === "cricket" ? $("cricket-scoring").value : "standard",
    clockRing: mode === "clock" ? $("clock-ring").value : "any",
    rounds: mode === "free" ? $("setup-rounds").valueAsNumber : 10,
  };
  const startingScores = [...fields.querySelectorAll("[data-start-score]")];
  if (startingScores.length) {
    config.startingScores = startingScores.map((input) => input.value === "" ? Number(mode) : input.valueAsNumber);
  }
  editProfile(() => {
    if (!setup.open || setupGame !== profile.game) return;
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, "0")).join("");
    const game = createGame(config, id, Date.now());
    multiplier = 1;
    persist({ ...profile, game }, evaluateGame(game));
    setup.close();
    navigateToGame();
  });
});
$("history-filter").addEventListener("change", () => {
  historyShown = historyPageSize;
  renderHistory();
});
$("history-more").addEventListener("click", () => {
  const previous = historyShown;
  historyShown += historyPageSize;
  renderHistory();
  $("history-games").children[previous]?.focus();
});
$("history-export").addEventListener("click", exportHistory);
$("history-import").addEventListener("click", () => $("history-file").click());
$("history-file").addEventListener("change", importHistory);
$("history-protect").addEventListener("click", protectStorage);
$("board").addEventListener("click", (event) => record(dartFromClick(event, $("board"))));
$("pass").addEventListener("click", () => record(null));
$("undo").addEventListener("click", () => editProfile(() => {
  if (!profile.game?.actions.length) return;
  const game = { ...profile.game, actions: profile.game.actions.slice(0, -1) };
  const next = evaluateGame(game);
  persist(saveGame(profile, game, next, Date.now()), next);
  multiplier = 1;
  renderGame();
  if ($("undo").disabled) $("turn-title").focus();
  announce("Dernière action annulée. Au tour de " + next.players[next.current].name + ".");
}));
$("entry-toggle").addEventListener("click", (event) => {
  const entry = event.target.dataset.entry;
  if (!entry) return;
  editProfile(() => {
    if (profile.entry === entry || !profile.game) return;
    persist({ ...profile, entry }, state);
    renderGame();
  });
});
function applyExternalProfile(raw) {
  externalRevision += 1;
  multiplier = 1;
  loadProfile(raw);
  if (setup.open) setup.close();
  if ($("details").open) $("details").close();
  renderStorage();
  renderRoute();
  announce("Partie mise à jour depuis un autre onglet.");
}

window.addEventListener("hashchange", () => renderRoute(true));
window.addEventListener("storage", (event) => {
  if ((event.key !== STORAGE_KEY && event.key !== null) || unsaved) return;
  const latest = localStorage.getItem(STORAGE_KEY);
  if (latest !== rawProfile) applyExternalProfile(latest);
});

initKeypad();
try {
  loadProfile(localStorage.getItem(STORAGE_KEY));
} catch {
  unsaved = true;
  storageStatus = "Le navigateur bloque le stockage local. Vous pouvez jouer tant que la page reste ouverte.";
}
renderStorage();
renderRoute();
if (typeof navigator.storage?.persist === "function") {
  $("history-protect").hidden = false;
  navigator.storage.persisted().then((isProtected) => {
    if (isProtected) showProtectedStorage();
  }).catch(() => {});
}
