import {
  checkout, clockGoal, CLOCK_RINGS, CRICKET_SCORING, CRICKET_TARGETS, createGame, DEFAULT_TEAM_NAMES,
  cricketScoring, dartLabel, evaluateGame, gameEnded, MODES, MODE_ORDER, STARTING_SCORE, teamIndex, winningTeams,
} from "./game.js";
import {
  decodeBackup, decodeProfile, emptyProfile, encodeBackup, mergeHistory, saveGame, STORAGE_KEY,
} from "./storage.js";
import { dartFromClick, drawBoard } from "./board.js";
import { createCameraInput } from "./camera.js";
import { buildLeaderboard, playerKey } from "./leaderboard.js";
import { AIM_OPTIONS, countDarts, impactLabel, validAim } from "./impacts.js";
import { impactSelection, playerDirectory, playerStats } from "./player-stats.js";
import { MORPION_GRID, VARIANT_MODES, variantOptions } from "./variants.js";
import { createAnnouncer, visitAnnouncement } from "./announcer.js";
import { botDart } from "./bot.js";
import { BOT_LEVELS, BOT_NAME, MATCH_LIMIT, supportsBot, supportsSets, undoActions } from "./match.js";

const $ = (id) => document.getElementById(id);
const setup = $("setup");
const camera = createCameraInput(recordCameraDart, () => setup.open);
const announcer = createAnnouncer((message) => {
  $("voice-status").textContent = message;
  $("voice-status").hidden = !message;
});
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const numberFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const marksSymbols = ["·", "/", "×", "✓"];
const routes = { "#partie": "game", "#historique": "history", "#classement": "ranking", "#regles": "rules" };
const views = ["home", "game", "history", "ranking", "rules"];
const staleEdit = "La partie a changé dans un autre onglet. Vérifiez le score avant de continuer.";
const historyPageSize = 25;
const configurableRounds = ["free", "superBull", "prisoner"];
let profile = emptyProfile();
let state = null;
let rawProfile = null;
let storageStatus = "";
let unsaved = false;
let multiplier = 1;
let setupNames = [];
let setupScores = [];
let setupTeamNames = [];
let setupTeamScores = [];
let setupGame = null;
let view = "home";
let externalRevision = 0;
let historyShown = historyPageSize;
let botTimer;
let selectedPlayer;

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
      return false;
    }
    return syncBeforeEdit() ? edit() : false;
  };
  if (!navigator.locks) return apply();
  return navigator.locks.request(STORAGE_KEY, apply).catch(() => {
    storageStatus = "L’action a échoué. Vérifiez le score avant de réessayer.";
    renderStorage();
    return false;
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
  if (view !== "ranking" && $("player-profile").open) $("player-profile").close();
  for (const name of views) $(name + "-view").hidden = name !== view;
  for (const link of document.querySelectorAll("[data-nav]")) {
    const active = link.dataset.nav === view || (link.dataset.nav === "play" && ["home", "game"].includes(view));
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (view === "home") renderHome();
  if (view === "game") renderGame();
  else {
    camera.show(null);
    announcer.stop();
  }
  if (view === "history") renderHistory();
  if (view === "ranking") renderRanking();
  scheduleBot();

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
  const resumable = profile.game && !gameEnded(state);
  $("quick-start-label").textContent = resumable ? "Reprendre la partie" : "Lancer un match";
  quick.dataset.resume = String(Boolean(resumable));
  renderHistoryList($("recent-games"), profile.history.slice(0, 3), false);
}

function initModeCatalog() {
  for (const mode of MODE_ORDER) {
    $("setup-mode").append(new Option(MODES[mode].title, mode));
    $("history-filter").append(new Option(MODES[mode].title, mode));
  }
  const cards = [];
  const rules = [];
  for (const mode of MODE_ORDER.filter((key) => Object.hasOwn(VARIANT_MODES, key))) {
    const definition = VARIANT_MODES[mode];
    const card = button("", "mode-card variant-card", () => openSetup(mode));
    const count = definition.max ? "2 joueurs ou 2 équipes" : definition.min === 1 ? "Solo ou à plusieurs" : definition.min + "+ joueurs";
    card.append(element("span", "mode-card-title", definition.title), element("span", "mode-description", definition.summary),
      element("span", "mode-card-bottom", count));
    const rule = element("article", "panel");
    rule.append(element("h2", "", definition.title), element("p", "", definition.rules));
    cards.push(card);
    rules.push(rule);
  }
  $("variant-cards").replaceChildren(...cards);
  $("variant-rules").replaceChildren(...rules);
  for (const [value, title] of Object.entries(BOT_LEVELS)) {
    $("bot-scoring").append(new Option(title, value));
    $("bot-precision").append(new Option(title, value));
  }
  $("sets-to-win").max = MATCH_LIMIT;
  $("legs-to-win").max = MATCH_LIMIT;
}

function namedField(title, placeholder, value, index, type) {
  const label = element("label", "", title);
  const input = element("input");
  input.type = "text";
  input.autocomplete = "off";
  input.maxLength = 24;
  input.placeholder = placeholder;
  input.value = value ?? "";
  input.dataset.index = index;
  input.dataset[type] = "";
  label.append(input);
  return label;
}

function startingScoreField(title, mode, value, index, type) {
  const label = element("label", "", title);
  const input = element("input");
  input.type = "number";
  input.inputMode = "numeric";
  input.min = STARTING_SCORE.min;
  input.max = STARTING_SCORE.max;
  input.step = 1;
  input.placeholder = mode;
  input.value = value ?? "";
  input.dataset.index = index;
  input.dataset[type] = "";
  input.setAttribute("aria-describedby", "handicap-help");
  label.append(input);
  return label;
}

function setupFields(attribute) {
  return [...$("player-fields").querySelectorAll("[data-" + attribute + "]")]
    .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
}

function rememberFields(attribute, draft) {
  for (const input of setupFields(attribute)) {
    draft[Number(input.dataset.index)] = input.value;
  }
}

function playerNameField(index, label) {
  return namedField(label, "Joueur " + (index + 1), setupNames[index], index, "playerName");
}

function renderPlayerFields() {
  rememberFields("player-name", setupNames);
  rememberFields("team-name", setupTeamNames);
  rememberFields("start-score", setupScores);
  rememberFields("team-score", setupTeamScores);
  const mode = $("setup-mode").value;
  const handicap = MODES[mode].family === "x01" && $("handicap").checked;
  const againstBot = $("setup-format").value === "bot";
  const teamSize = Number($("setup-format").value);
  const count = againstBot ? 1 : Number($("player-count").value);
  const individualField = (_, index) => {
    const field = element("div", "player-field");
    field.append(playerNameField(index, againstBot ? "Ton nom" : "Nom du joueur " + (index + 1)));
    if (handicap) {
      const title = againstBot ? "Ton score de départ" : "Départ du joueur " + (index + 1);
      field.append(startingScoreField(title, mode, setupScores[index], index, "startScore"));
    }
    return field;
  };
  const fields = teamSize ? DEFAULT_TEAM_NAMES.map((defaultName, index) => {
    const roster = element("fieldset", "team-roster");
    roster.append(element("legend", "", defaultName));
    roster.append(namedField("Nom de l’équipe", defaultName, setupTeamNames[index], index, "teamName"));
    if (handicap) roster.append(startingScoreField("Score de départ", mode, setupTeamScores[index], index, "teamScore"));
    for (let slot = 0; slot < teamSize; slot += 1) {
      roster.append(playerNameField(slot * 2 + index, "Joueur " + (index === 0 ? "A" : "B") + (slot + 1)));
    }
    return roster;
  }) : Array.from({ length: count }, individualField);
  if (againstBot && handicap) {
    const field = element("div", "player-field bot-start-score");
    field.append(startingScoreField("Score de départ du bot", mode, setupScores[1], 1, "startScore"));
    fields.push(field);
  }
  $("player-fields").replaceChildren(...fields);
  $("handicap-help").hidden = !handicap;
}

function renderSetupOptions() {
  const mode = $("setup-mode").value;
  const { family, min = mode === "cricket" ? 2 : 1, max = 6 } = MODES[mode];
  $("x01-options").hidden = family !== "x01";
  $("cricket-field").hidden = family !== "cricket";
  $("clock-field").hidden = family !== "clock";
  $("rounds-field").hidden = !configurableRounds.includes(mode);
  $("setup-rounds").disabled = $("rounds-field").hidden;
  const count = $("player-count");
  for (const option of count.options) {
    option.disabled = Number(option.value) < min || Number(option.value) > max;
  }
  count.value = Math.max(min, Math.min(max, Number(count.value)));
  const format = $("setup-format");
  format.querySelector('[value="bot"]').disabled = !supportsBot(mode);
  if (format.value === "bot" && !supportsBot(mode)) format.value = "";
  const againstBot = format.value === "bot";
  const teamSize = Number(format.value);
  for (const option of $("setup-mode").options) {
    option.disabled = againstBot && !supportsBot(option.value);
  }
  $("bot-options").hidden = !againstBot;
  $("player-count-field").hidden = Boolean(teamSize) || againstBot;
  $("team-order").hidden = !teamSize;
  $("team-third").hidden = teamSize !== 3;
  $("handicap-label").textContent = teamSize ? "Score de départ par équipe" : "Score de départ par joueur";
  const solo = !againstBot && !teamSize && Number($("player-count").value) < 2;
  const series = supportsSets(mode) && (againstBot || teamSize || Number(count.value) === 2);
  $("match-options").hidden = !series;
  $("match-fields").hidden = !series || !$("match-sets").checked;
  $("sets-to-win").disabled = $("match-fields").hidden;
  $("legs-to-win").disabled = $("match-fields").hidden;
  const cricket = $("cricket-scoring");
  cricket.querySelector('[value="cutthroat"]').disabled = solo;
  if (solo && cricket.value === "cutthroat") cricket.value = "standard";
  $("cricket-help").textContent = {
    standard: "Les marques en trop vous rapportent des points.",
    none: "Fermez toutes les cibles en premier pour gagner.",
    cutthroat: "Les points de pénalité vont aux adversaires encore ouverts. Le plus petit total l’emporte.",
  }[cricket.value];
  $("clock-help").textContent = $("clock-ring").value === "double"
    ? "Terminez sur le bull à 50." : "Les bulls à 25 et à 50 sont valides à la dernière étape.";
  $("clock-help").hidden = !$("clock-bull").checked;
  $("variant-help").hidden = family !== "variant";
  $("variant-help").textContent = VARIANT_MODES[mode]?.rules ?? "";
  $("variant-options").hidden = !["shanghai", "shooter"].includes(mode);
  const option = $("variant-option");
  if (option.dataset.mode !== mode) {
    option.dataset.mode = mode;
    if (mode === "shanghai") {
      $("variant-option-label").textContent = "Nombre de manches";
      option.replaceChildren(new Option("7 manches", 7), new Option("20 manches", 20));
    } else if (mode === "shooter") {
      $("variant-option-label").textContent = "Score à atteindre";
      option.replaceChildren(...[500, 250, 1000].map((number) => new Option(number + " points", number)));
    }
  }
}

function openSetup(mode, config = profile.game?.config, format) {
  setupGame = profile.game;
  setupNames = config?.bot ? [config.names[0]] : config ? [...config.names] : [];
  const savedScores = config?.mode === mode ? config.startingScores ?? [] : [];
  setupScores = config?.teamSize ? [] : [...savedScores];
  setupTeamScores = config?.teamSize ? [...savedScores] : [];
  setupTeamNames = config?.teamNames ? [...config.teamNames] : [];
  $("player-fields").replaceChildren();
  $("setup-mode").value = mode;
  $("setup-format").value = format ?? (config?.bot && supportsBot(mode) ? "bot" : config?.teamSize ?? "");
  $("player-count").value = config?.names.length ?? (mode === "clock" || mode === "free" ? 1 : 2);
  $("bot-scoring").value = config?.bot?.scoring ?? "club";
  $("bot-precision").value = config?.bot?.precision ?? "club";
  $("match-sets").checked = Boolean(config?.match);
  $("sets-to-win").value = config?.match?.setsToWin ?? 2;
  $("legs-to-win").value = config?.match?.legsToWin ?? 3;
  $("double-out").checked = config && MODES[config.mode].family === "x01" ? config.doubleOut : mode !== "301";
  $("handicap").checked = savedScores.length > 0;
  $("cricket-scoring").value = config ? cricketScoring(config) : "standard";
  $("clock-ring").value = config?.clockRing ?? "any";
  $("clock-bull").checked = config?.mode === "clock" && config.clockBull !== false;
  $("setup-rounds").value = config?.rounds ?? 10;
  const replacing = profile.game && profile.game.actions.length > 0 && !gameEnded(state);
  $("replace-note").hidden = !replacing;
  $("start-game").firstChild.textContent = replacing ? "Remplacer et démarrer " : "Démarrer ";
  renderSetupOptions();
  if (config?.mode === mode && config?.variant && ["shanghai", "shooter"].includes(mode)) {
    $("variant-option").value = config.variant.rounds ?? config.variant.target;
  }
  renderPlayerFields();
  setup.showModal();
  scheduleBot();
}

function scoreboardValue(side, config) {
  if (state.family === "cricket" && cricketScoring(config) === "none") {
    return side.marks.filter((marks) => marks === 3).length + " / 7";
  }
  if (state.family !== "clock") return side.value;
  if (side.value > clockGoal(config)) return "✓";
  return side.value === 21 ? "Bull" : side.value;
}

function resultWinners(config, winners) {
  return config.teamSize ? winningTeams(winners) : winners;
}

function resultNames(config, winners) {
  const names = config.teamNames ?? config.names;
  return resultWinners(config, winners).map((index) => names[index]);
}

function isBotTurn() {
  return Boolean(profile.game?.config.bot && state?.current === 1 && !gameEnded(state) && !state.match?.intermission);
}

function scheduleBot() {
  window.clearTimeout(botTimer);
  if (view !== "game" || setup.open || document.hidden || !isBotTurn()) return;
  const game = profile.game;
  botTimer = window.setTimeout(() => {
    if (view === "game" && !setup.open && !document.hidden && profile.game === game && isBotTurn()) {
      record(botDart(game.config, state), game.actions, true);
    }
  }, 620);
}

function renderScoreboard() {
  const { config } = profile.game;
  const list = element("ul", "players-list");
  const current = state.teams ? teamIndex(state.current) : state.current;
  const winners = resultWinners(config, state.winners);
  const tied = winners.length > 1;
  (state.teams ?? state.players).forEach((side, index) => {
    const active = current === index && !gameEnded(state) && !state.match?.intermission;
    const winner = winners.includes(index);
    const row = element("li", "player-score" + (active ? " active" : "") + (winner ? " winner" : ""));
    const info = element("div");
    info.append(element("div", "player-name", side.name));
    const identity = state.teams ? "" : "Joueur " + (index + 1);
    let label = active ? (state.teams ? "À jouer · " + state.players[state.current].name : "À jouer")
      : winner ? (tied ? "Égalité" : "Victoire") : identity;
    if (config.startingScores) label += (label ? " · " : "") + "Départ " + config.startingScores[index];
    if (label) info.append(element("small", "", label));
    if (state.match) {
      const { sets, legs } = state.match;
      const setText = sets[index] + (sets[index] === 1 ? " set" : " sets");
      const legText = legs[index] + (legs[index] === 1 ? " manche" : " manches");
      info.append(element("small", "match-score", setText + " · " + legText));
    }
    if (state.teams) {
      const members = config.names.filter((_, memberIndex) => teamIndex(memberIndex) === index);
      info.append(element("small", "team-members", members.join(" · ")));
    }
    if (["killer", "knockout"].includes(config.mode)) {
      const participants = state.teams ? state.players.map((_, memberIndex) => memberIndex)
        .filter((memberIndex) => teamIndex(memberIndex) === index) : [index];
      for (const memberIndex of participants) {
        const player = state.players[memberIndex];
        const prefix = state.teams ? player.name + " · " : "";
        let status = player.alive ? "En lice" : "Éliminé";
        if (config.mode === "killer") {
          status = "D" + config.variant.numbers[memberIndex] + " · " + (player.alive
            ? player.value + " vie(s)" + (player.killer ? " · Activé" : "") : "Éliminé");
        }
        info.append(element("small", "team-members", prefix + status));
      }
    }
    row.append(info, element("strong", "player-value", scoreboardValue(side, config)));
    if (state.family === "cricket") {
      const marks = element("div", "cricket-marks");
      for (const [markIndex, count] of side.marks.entries()) {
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
    if (profile.game.config.mode === "baseball") result = turn.change + " course(s)";
    else if (turn.note) result = (turn.change ? turn.change + " pts · " : "") + turn.note;
    else if (turn.marks && state.family === "variant") result = turn.marks + (profile.game.config.mode === "prisoner" ? " libération(s)" : " marque(s)");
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
  let entry = profile.entry;
  const automatic = isBotTurn();
  if (entry === "board" && !automatic && !drawBoard($("board"), target)) entry = "keypad";
  $("entry-toggle").hidden = automatic;
  $("keypad").hidden = automatic || entry !== "keypad";
  $("board-entry").hidden = automatic || entry !== "board";
  $("camera-entry").hidden = automatic || entry !== "camera";
  $("special-keys").hidden = automatic || entry === "camera";
  const aim = $("aim-choice");
  const turn = aimTurn();
  if (aim.dataset.turn !== turn) {
    aim.dataset.turn = turn;
    aim.value = "";
    renderAim();
  }
  $("throw-aim").hidden = automatic || entry === "camera";
  const selectingCell = profile.game.config.mode === "morpion" && state.extra.cell === null;
  const useCamera = view === "game" && entry === "camera";
  camera.show(useCamera ? {
    id: profile.game.id, turn: state.journal.length, actions: profile.game.actions, canScore: !automatic && !selectingCell,
  } : null);
  for (const key of $("keypad").querySelectorAll("button")) key.disabled = selectingCell;
  for (const key of $("special-keys").querySelectorAll("button")) key.disabled = selectingCell;
  for (const key of $("entry-toggle").querySelectorAll("button")) {
    key.setAttribute("aria-pressed", String(key.dataset.entry === entry));
  }
  for (const key of $("keypad").querySelectorAll("[data-segment]")) {
    key.classList.toggle("target", Number(key.dataset.segment) === target);
  }
  for (const key of $("special-keys").querySelectorAll("button")) {
    key.classList.toggle("target", target === 25 && key.textContent.startsWith("Bull"));
  }
  renderMultiplier();
}

function aimTurn() {
  return profile.game ? profile.game.id + ":" + state.journal.length : "";
}

function renderAim() {
  const aim = $("aim-choice").value;
  $("throw-aim").querySelector("summary").textContent = aim ? "Visée · " + AIM_OPTIONS[aim] : "Renseigner la visée";
}

function gameSettings(config) {
  const family = MODES[config.mode].family;
  const parts = [];
  if (config.teamSize) parts.push(config.teamSize + " contre " + config.teamSize);
  if (config.bot) parts.push("Bot · Score " + BOT_LEVELS[config.bot.scoring] + " / Précision " + BOT_LEVELS[config.bot.precision]);
  if (config.match) parts.push(config.match.setsToWin + (config.match.setsToWin === 1 ? " set à gagner" : " sets à gagner"));
  const format = parts.length ? parts.join(" · ") + " · " : "";
  if (family === "x01") {
    const finish = config.doubleOut ? "Double de finition" : "Finition libre";
    return format + finish + (config.startingScores ? " · Handicap" : "");
  }
  if (family === "cricket") return format + CRICKET_SCORING[cricketScoring(config)];
  if (family === "free") return format + config.rounds + (config.rounds === 1 ? " tour par joueur" : " tours par joueur");
  if (family === "clock") return format + CLOCK_RINGS[config.clockRing ?? "any"] + (config.clockBull === false ? "" : " · Bull final");
  if (config.mode === "shanghai") return format + config.variant.rounds + " manches";
  if (config.mode === "shooter") return format + "Objectif " + config.variant.target + " points";
  if (configurableRounds.includes(config.mode)) return format + config.rounds + " tours par joueur";
  return format + MODES[config.mode].summary;
}

function summaryLabel(config, player) {
  const { family } = MODES[config.mode];
  if (family === "cricket") return player.points + " marques";
  if (family === "clock") return Math.min(player.value - 1, clockGoal(config)) + " / " + clockGoal(config) + " cibles";
  if (config.mode === "170") return player.value ? player.value + " points restants" : (player.matchDarts ?? player.darts) + " fléchette(s) pour sortir";
  if (config.mode === "baseball") return player.value + " course(s)";
  if (config.mode === "killer") return player.value + " vie(s) restante(s)";
  if (config.mode === "knockout") return player.value + " encore en lice";
  if (config.mode === "morpion") return player.value + " case(s) gagnée(s)";
  if (config.mode === "prisoner") return player.value + " prisonnier(s)";
  return (family === "x01" ? player.points : player.value) + " points";
}

function teamSummary(config, team, index) {
  const family = MODES[config.mode].family;
  if (family === "x01") {
    const starting = config.startingScores?.[index] ?? Number(config.mode);
    return "Départ à " + starting + " · " + team.value + " points restants";
  }
  if (family === "cricket") {
    const closed = team.closedTargets ?? team.marks.filter((mark) => mark === 3).length;
    const scoring = cricketScoring(config);
    const points = scoring === "none" ? "" : " · " + team.value + (scoring === "cutthroat" ? " pts de pénalité" : " points");
    return closed + " / 7 cibles fermées" + points;
  }
  return summaryLabel(config, team);
}

function targetLabel([number, ring]) {
  if (number === null) return ring === 2 ? "Un double numéroté" : "Un triple";
  if (number === 25) return ring === 2 ? "Bull 50" : "Bull 25 ou 50";
  const name = { 1: "Simple ", 2: "Double ", 3: "Triple " }[ring] ?? "";
  return name + number;
}

function variantHint(config, side, player) {
  const mode = config.mode;
  if (mode === "killer") {
    return player.killer ? "Visez un double adverse. Votre double : D" + config.variant.numbers[state.current] + "."
      : "Touchez votre double " + config.variant.numbers[state.current] + " pour vous activer.";
  }
  if (mode === "scram") {
    const closed = state.extra.scramMarks.filter((marks) => marks === 3).length;
    const blocker = (state.teams ? teamIndex(state.current) : state.current) === state.extra.stopper;
    return "Manche " + state.extra.phase + " sur 2 · " + (blocker ? "Bloqueur" : "Marqueur") + " · " + closed + " / 21 cibles fermées";
  }
  if (mode === "shooter") return side.value + " / " + config.variant.target + " points";
  if (mode === "prisoner") return "Prisons : 5, 12 et 17 · " + side.value + " fléchette(s) capturée(s)";
  if (mode === "170") {
    const route = checkout(side.value, 3 - state.darts.length, true);
    const pending = (state.teams ?? state.players).some((entry) => entry.finished) ? "Dernier tour · " : "";
    return pending + (route.length ? "Sortie possible · " + route.map(dartLabel).join(" → ") : "Points restants · " + side.value);
  }
  if (mode === "morpion" && !state.target) return "Choisissez une case libre avant de lancer.";
  const retry = mode === "knockout" && state.extra.retry ? "Tout le monde rejoue · " : "";
  return retry + "Cible à toucher · " + targetLabel(state.target);
}

function chooseCell(index) {
  const actions = profile.game?.actions;
  editProfile(() => {
    if (profile.game?.actions !== actions || gameEnded(state) || state.darts.length || state.extra.grid[index] !== null) return;
    const game = { ...profile.game, actions: [...actions, { cell: index }] };
    const next = evaluateGame(game);
    persist(saveGame(profile, game, next, Date.now()), next);
    renderRoute();
  });
}

function renderVariantBoard(config, board = $("variant-board"), finished = false) {
  board.hidden = !["morpion", "scram"].includes(config.mode);
  if (board.hidden) return;
  if (config.mode === "scram") {
    const list = element("div", "scram-grid");
    state.extra.scramMarks.forEach((marks, index) => {
      const target = index === 20 ? "Bull" : index + 1;
      const text = target + " · " + (marks === 3 ? "✓" : marks);
      const tile = element("span", marks === 3 ? "closed" : "", text);
      tile.setAttribute("aria-label", target + " " + marks + " sur 3");
      list.append(tile);
    });
    board.replaceChildren(list);
    return;
  }
  const selected = document.activeElement?.dataset.cell;
  const grid = element("div", "morpion-grid");
  for (const [index, zone] of MORPION_GRID.entries()) {
    const occupant = state.extra.grid[index];
    const text = occupant === null ? targetLabel(zone) : ["X", "O"][occupant];
    const key = button(text, "score-key", () => chooseCell(index));
    key.disabled = finished || occupant !== null || state.darts.length > 0;
    key.dataset.cell = index;
    key.setAttribute("aria-label", "Case " + (index + 1) + " · " + targetLabel(zone) + (occupant === null ? "" : " · " + text));
    key.setAttribute("aria-pressed", String(state.extra.cell === index));
    grid.append(key);
  }
  board.replaceChildren(grid);
  if (selected !== undefined) grid.children[Number(selected)]?.focus({ preventScroll: true });
}

function setScoreText(match) {
  return match.sets.join(" – ") + " en sets";
}

function renderMatchOverview(config) {
  const overview = $("match-overview");
  overview.hidden = !state.match;
  if (!state.match) return;
  const { setNumber, legNumber, starter } = state.match;
  const target = config.match.legsToWin + (config.match.legsToWin === 1 ? " manche pour gagner le set" : " manches pour gagner le set");
  overview.replaceChildren(element("strong", "", "Set " + setNumber + " · Manche " + legNumber),
    element("span", "", setScoreText(state.match) + " · " + target),
    element("span", "", "Premier lancer · " + config.names[starter]));
}

function renderGame() {
  const { config, actions } = profile.game;
  const ended = gameEnded(state);
  const intermission = Boolean(state.match?.intermission);
  const automatic = isBotTurn();
  const player = state.players[state.current];
  const side = state.teams?.[teamIndex(state.current)] ?? player;
  $("game-title").textContent = MODES[config.mode].title;
  $("game-subtitle").textContent = gameSettings(config);
  $("game-result").hidden = !ended;
  $("end-stats").hidden = !ended;
  $("live-entry").hidden = ended || intermission;
  $("match-interval").hidden = !intermission;
  $("result-variant-board").hidden = true;
  $("result-variant-board").replaceChildren();
  $("pass").hidden = ended || intermission || automatic;
  $("entry-panel").setAttribute("aria-labelledby", ended ? "winner-title" : intermission ? "match-interval-title" : "turn-title");
  $("undo").disabled = !actions.length;
  $("voice-controls").hidden = !announcer.supported;
  $("voice-toggle").setAttribute("aria-pressed", String(profile.voice));
  $("voice-language").options[0].disabled = !announcer.frenchSupported;
  $("voice-language").options[1].disabled = !announcer.englishSupported;
  $("voice-language").value = profile.voiceLanguage;
  renderMatchOverview(config);
  renderScoreboard();
  renderJournal();
  if (ended) {
    camera.show(null);
    const names = resultNames(config, state.winners);
    if (!names.length) $("winner-title").textContent = "Défi terminé à zéro";
    else if (names.length > 1) $("winner-title").textContent = "Égalité · " + names.join(", ");
    else $("winner-title").textContent = state.teams ? "Victoire · " + names[0] : names[0] + (config.match ? " remporte le match" : " remporte la partie");
    const first = state.winners[0];
    const winnerTeam = teamIndex(first);
    $("winner-detail").textContent = state.match ? setScoreText(state.match)
      : !names.length ? "Rejoue pour aller jusqu’au bull."
      : state.teams
      ? teamSummary(config, state.teams[winnerTeam], winnerTeam)
      : summaryLabel(config, state.players[first]);
    $("end-stats-grid").replaceChildren(...resultStats(config, state.players, state.winners));
    if (config.mode === "morpion") renderVariantBoard(config, $("result-variant-board"), true);
    return;
  }

  if (intermission) {
    camera.show(view === "game" && profile.entry === "camera" ? {
      id: profile.game.id, turn: state.journal.length, actions, canScore: false,
    } : null);
    const { winner, setWon, legs, nextStarter } = state.match;
    const name = (config.teamNames ?? config.names)[winner];
    $("match-interval-kind").textContent = setWon ? "FIN DE SET" : "FIN DE MANCHE";
    $("match-interval-title").textContent = (setWon ? "Set gagné · " : "Manche gagnée · ") + name;
    $("match-interval-detail").textContent = (setWon ? setScoreText(state.match) : legs.join(" – ") + " dans le set")
      + " · Prochain premier lancer " + config.names[nextStarter];
    return;
  }

  $("turn-title").textContent = player.name;
  const maxRounds = state.family === "free" ? config.rounds : state.maxRounds;
  const leg = state.match ? "Set " + state.match.setNumber + " · Manche " + state.match.legNumber + " · " : "";
  const round = leg + "Tour " + state.round + (maxRounds ? " / " + maxRounds : "");
  $("turn-round").textContent = state.teams ? round + " · " + side.name : round;
  const maxDarts = state.maxDarts ?? 3;
  const slots = Array.from({ length: maxDarts }, (_, index) => {
    const dart = state.darts[index];
    const slot = element("li", dart ? "filled" : "", dart ? dartLabel(dart) : "–");
    slot.setAttribute("aria-label", "Fléchette " + (index + 1) + " · " + (dart ? dartLabel(dart) : "À jouer"));
    return slot;
  });
  $("turn-slots").replaceChildren(...slots);
  let target;
  let hint = "Total · " + side.value + " points";
  if (state.family === "clock") {
    target = side.value === 21 ? 25 : side.value;
    const ring = config.clockRing ?? "any";
    const prefix = { any: "", double: "Double ", triple: "Triple " }[ring];
    const label = target === 25 ? (ring === "double" ? "Bull 50" : "Bull 25 ou 50") : prefix + target;
    hint = "Cible à toucher · " + label;
  } else if (state.family === "x01") {
    const route = checkout(side.value, 3 - state.darts.length, config.doubleOut);
    hint = route.length ? "Finition possible · " + route.map(dartLabel).join(" → ") : "Points restants · " + side.value;
  } else if (state.family === "cricket") {
    hint = side.marks.filter((marks) => marks === 3).length + " / 7 cibles fermées";
    const scoring = cricketScoring(config);
    if (scoring !== "none") hint += " · " + side.value + (scoring === "cutthroat" ? " pts de pénalité" : " points");
  } else if (state.family === "variant") {
    target = state.target?.[0] ?? (config.mode === "killer" && !player.killer ? config.variant.numbers[state.current] : undefined);
    hint = variantHint(config, side, player);
  }
  $("turn-hint").textContent = automatic ? "Le bot lance. " + hint : hint;
  const lastTurn = state.journal.at(-1);
  const justBusted = !state.darts.length && lastTurn?.bust;
  $("bust-notice").hidden = !justBusted;
  $("bust-notice").textContent = justBusted ? "Volée de " + state.players[lastTurn.playerIndex].name + " annulée." : "";
  renderVariantBoard(config);
  renderEntry(target);
}

function record(dart, expectedActions, automated = false) {
  const turn = aimTurn();
  const aim = $("aim-choice").value;
  multiplier = 1;
  renderMultiplier();
  return editProfile(() => {
    if (expectedActions && profile.game?.actions !== expectedActions) return false;
    return recordDart(dart, automated, aimTurn() === turn ? aim : "");
  });
}

function recordCameraDart(dart, actions, isCurrent) {
  return editProfile(() => {
    if (view !== "game" || profile.entry !== "camera" || profile.game?.actions !== actions || !isCurrent()) return false;
    return recordDart(dart, false, "");
  });
}

function recordDart(dart, automated, aim) {
  if (!profile.game || gameEnded(state) || state.match?.intermission || isBotTurn() !== automated) return false;
  if (automated && (view !== "game" || setup.open || document.hidden)) return false;
  if (dart && profile.game.config.mode === "morpion" && state.extra.cell === null) {
    announce("Choisissez une case libre avant de lancer.");
    return false;
  }
  const previous = state.current;
  const turnsBefore = state.journal.length;
  const action = automated ? { bot: dart } : dart && validAim(aim) ? { dart, aim } : dart;
  const game = { ...profile.game, actions: [...profile.game.actions, action] };
  const next = evaluateGame(game);
  persist(saveGame(profile, game, next, Date.now()), next);
  renderRoute();
  const lastTurn = next.journal.at(-1);
  const endedTurn = next.journal.length > turnsBefore;
  if (view === "game" && endedTurn && profile.voice) {
    const language = profile.voiceLanguage;
    announcer.say(visitAnnouncement(lastTurn, next.family, game.config.mode, language), language);
  }
  if (gameEnded(next)) {
    if (view === "game") $("winner-title").focus();
    return true;
  }
  if (next.match?.intermission) {
    if (view === "game") $("match-interval-title").focus();
    return true;
  }
  const message = dart === null ? "Tour passé" : dartLabel(dart);
  if (endedTurn && lastTurn.bust) {
    announce("Volée annulée. Au tour de " + next.players[next.current].name + ".");
  } else if (endedTurn || previous !== next.current) {
    announce(message + ". Au tour de " + next.players[next.current].name + ".");
  } else {
    announce(message + " · Fléchette " + next.darts.length + " sur " + (next.maxDarts ?? 3) + ".");
  }
  return true;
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
    const { config, winners } = result;
    const names = resultNames(config, winners);
    const time = element("time", "", dateFormat.format(result.endedAt));
    time.dateTime = new Date(result.endedAt).toISOString();
    const format = config.teamSize ? " · " + config.teamSize + "v" + config.teamSize : config.bot ? " · Bot" : "";
    const outcome = names.length ? (names.length > 1 ? "Égalité · " : "") + names.join(", ") : "Défi terminé à zéro";
    const score = result.match ? " · " + setScoreText(result.match) : "";
    row.append(element("strong", "", MODES[config.mode].title + format), element("span", "", outcome + score), time);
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

function renderRanking() {
  const ranking = buildLeaderboard(profile.history);
  $("ranking-empty").hidden = ranking.length > 0;
  $("ranking-results").hidden = ranking.length === 0;
  const podium = ranking.slice(0, 3).map((player, index) => {
    const card = element("li", "podium-place podium-place-" + (index + 1));
    const label = player.wins === 1 ? "victoire" : "victoires";
    const position = index === 0 ? "1re place" : (index + 1) + "e place";
    card.append(element("span", "podium-rank", position), playerLink(player.name, "podium-name"),
      element("span", "podium-wins", player.wins + " " + label));
    return card;
  });
  $("podium").replaceChildren(...podium);
  $("podium").dataset.count = podium.length;
  const rows = ranking.map((player, index) => {
    const row = element("tr");
    const name = element("th");
    name.scope = "row";
    name.append(playerLink(player.name));
    row.append(element("td", "rank-number", index + 1), name, element("td", "rank-wins", player.wins),
      element("td", "", player.games), element("td", "", player.streak));
    return row;
  });
  $("ranking-rows").replaceChildren(...rows);

  const rankedKeys = new Set(ranking.map(({ name }) => playerKey(name)));
  const unranked = playerDirectory(profile.history).filter(([key]) => !rankedKeys.has(key));
  $("unranked-players").hidden = unranked.length === 0;
  $("unranked-list").replaceChildren(...unranked.map(([, name]) => {
    const item = element("li");
    item.append(playerLink(name));
    return item;
  }));
}

function playerLink(name, className = "") {
  const link = button(name, "player-link " + className, () => openPlayerProfile(name));
  link.setAttribute("aria-label", "Voir la fiche de " + name);
  return link;
}

function openPlayerProfile(name) {
  selectedPlayer = playerKey(name);
  const stats = playerStats(profile.history, selectedPlayer);
  const modes = MODE_ORDER.filter((mode) => stats.modes.has(mode));
  for (const id of ["player-mode", "impact-mode"]) {
    $(id).replaceChildren(new Option("Tous les modes", ""), ...modes.map((mode) => new Option(MODES[mode].title, mode)));
    $(id).value = "";
  }
  const doubles = Object.keys(stats.aims).filter((aim) => aim.startsWith("D"))
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  $("impact-aim").replaceChildren(new Option("Toutes les fléchettes", ""), new Option(AIM_OPTIONS["20"], "20"),
    new Option("Tous les doubles visés", "double"), ...doubles.map((aim) => new Option(AIM_OPTIONS[aim], aim)));
  $("player-title").textContent = name;
  $("impact-aim").value = "";
  $("impact-breakdown").open = false;
  renderPlayerProfile(stats);
  renderImpactMap(stats);
  $("player-profile").showModal();
}

function renderPlayerProfile(stats = playerStats(profile.history, selectedPlayer, $("player-mode").value)) {
  const competitive = stats.games - stats.solo;
  const winRate = competitive ? numberFormat.format(stats.wins / competitive * 100) + " %" : "—";
  const metrics = [
    ["Parties", stats.games], ["Victoires", stats.wins], ["Défaites", stats.losses], ["Égalités", stats.draws],
    ["Taux de victoire", winRate], ["Fléchettes lancées", stats.darts],
  ];
  if (stats.solo) metrics.push(["Parties en solo", stats.solo]);
  if (!Object.keys(stats.averages).length) metrics.push(["Moyenne par volée", "—", true]);
  for (const [unit, { points, turns, best }] of Object.entries(stats.averages)) {
    metrics.push(["Moyenne par volée", numberFormat.format(points / turns) + " " + unit, true],
      ["Meilleure volée", numberFormat.format(best) + " " + unit, true]);
  }
  $("player-metrics").replaceChildren(...metrics.map(([label, value, wide]) => {
    const metric = element("div", wide ? "wide-metric" : "");
    metric.append(element("dt", "", label), element("dd", "", value));
    return metric;
  }));
  const scope = $("player-mode").value ? "" : "Les points regroupent le 301, le 501, le 701 et le score libre. Le Cricket se mesure en marques. ";
  $("player-average-help").textContent = scope + "La moyenne utilise les parties dont le nombre de volées a été enregistré.";
}

function renderImpactMap(stats = playerStats(profile.history, selectedPlayer, $("impact-mode").value)) {
  const aim = $("impact-aim").value;
  const counts = impactSelection(stats, aim);
  const darts = countDarts(counts);
  const misses = counts.M ?? 0;
  const hits = Object.entries(counts).filter(([zone]) => zone !== "M").sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr", { numeric: true }));
  $("impact-data").hidden = darts === 0;
  $("impact-empty").hidden = darts > 0;
  if (!darts) {
    $("impact-empty").textContent = aim
      ? "Aucun lancer avec cette visée. Utilise « Renseigner la visée » pendant une partie pour alimenter ce filtre."
      : "Aucun impact enregistré pour ces parties. La carte se remplit à mesure que tu termines de nouvelles parties.";
    return;
  }

  const coverage = !aim && darts < stats.darts ? " sur " + numberFormat.format(stats.darts) : "";
  const leaders = hits.filter(([, count]) => count === hits[0][1]);
  const mostHit = leaders.length === 1 ? " · Zone la plus touchée · " + impactLabel(leaders[0][0])
    : leaders.length === 2 ? " · Zones les plus touchées · " + leaders.map(([zone]) => impactLabel(zone)).join(", ") : "";
  $("impact-summary").textContent = numberFormat.format(darts) + coverage + " fléchettes analysées · "
    + numberFormat.format(misses) + " manquée" + (misses === 1 ? "" : "s") + mostHit;
  $("impact-board").hidden = !drawBoard($("impact-board"), undefined, counts);
  $("impact-legend").hidden = $("impact-board").hidden || !hits.length;
  $("impact-zones").replaceChildren(...[...hits, ...(misses ? [["M", misses]] : [])].map(([zone, count]) => {
    const row = element("li");
    row.append(element("span", "", impactLabel(zone)), element("strong", "", numberFormat.format(count)));
    return row;
  }));
}

function resultStats(config, players, winners) {
  const family = MODES[config.mode].family;
  const tied = resultWinners(config, winners).length > 1;
  return players.map((player, index) => {
    const winner = winners.includes(index);
    const card = element("article", winner ? "result-stat winner-stat" : "result-stat");
    const outcome = winner ? (tied ? " · Égalité" : " · Victoire") : "";
    card.append(element("h3", "", config.names[index] + outcome));
    if (config.teamSize) card.append(element("p", "field-help", config.teamNames[teamIndex(index)]));
    const metrics = [["Fléchettes lancées", player.darts]];
    if (player.turns !== undefined) metrics.push(["Tours comptés", player.turns]);
    const average = player.darts ? numberFormat.format(player.points * 3 / player.darts) : "—";
    if (family === "x01" || family === "free") {
      if (family === "x01" && !config.teamSize) {
        metrics.push(["Score de départ", config.startingScores?.[index] ?? Number(config.mode)]);
        metrics.push([config.match ? "Reste en dernière manche" : "Points restants", player.value]);
      }
      metrics.push(["Points marqués", player.points], ["Moyenne par 3 fléchettes", average], ["Meilleure volée", player.best + " pts"]);
    } else if (family === "cricket") {
      const scoring = cricketScoring(config);
      if (!config.teamSize && !config.match && scoring !== "none") {
        metrics.push([scoring === "cutthroat" ? "Points de pénalité" : "Points marqués", player.value]);
      }
      const closed = player.closedTargets ?? player.marks?.filter((mark) => mark === 3).length;
      if (!config.teamSize && !config.match && closed !== undefined) metrics.push(["Cibles fermées", closed + " / 7"]);
      metrics.push(["Marques validées", player.points], ["Marques par 3 fléchettes", average]);
      if (player.turns !== undefined) metrics.push(["Meilleure volée", player.best + " marque(s)"]);
    } else if (family === "clock") {
      const hit = config.teamSize ? player.points : Math.min(player.value - 1, clockGoal(config));
      const accuracy = player.darts ? numberFormat.format(100 * hit / player.darts) + " %" : "—";
      metrics.push(["Cibles validées", config.teamSize ? hit : hit + " / " + clockGoal(config)], ["Précision", accuracy]);
      if (player.turns !== undefined) metrics.push(["Meilleure volée", player.best + " cible(s)"]);
    } else {
      const units = {
        baseball: "Courses", killer: "Vies adverses retirées", knockout: "Cibles touchées",
        morpion: "Cases gagnées", prisoner: "Fléchettes libérées",
      };
      metrics.push([units[config.mode] ?? "Points marqués", player.points]);
      if (!config.teamSize || config.mode === "killer") metrics.push(["Résultat", summaryLabel(config, player)]);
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
  const { config, players, teams, winners } = result;
  $("details-title").textContent = MODES[config.mode].title + " · Résultat";
  const replay = button("Rejouer ce mode", "button primary", () => {
    $("details").close();
    openSetup(config.mode, config);
  });
  const teamResults = !result.match ? teams?.map((team, index) => {
    const row = element("div", "team-result");
    row.append(element("strong", "", config.teamNames[index]), element("span", "", teamSummary(config, team, index)));
    return row;
  }) ?? [] : [];
  const matches = result.match ? [
    element("strong", "", setScoreText(result.match)),
    element("p", "field-help", result.match.setScores.map((score, index) => "Set " + (index + 1) + " · " + score.join(" – ")).join(" | ")),
  ] : [];
  $("details-content").replaceChildren(
    element("p", "turn-hint", dateFormat.format(result.endedAt) + " · " + gameSettings(config)),
    ...matches,
    ...teamResults,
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
    const unfinished = profile.game && !gameEnded(state) ? profile.game.id : undefined;
    const history = mergeHistory(profile.history, imported, unfinished);
    const count = history.length - profile.history.length;
    if (!count) {
      historyFeedback("Aucune nouvelle partie à importer.");
      return;
    }
    persist({ ...profile, history }, state);
    renderRoute();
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
$("bot-start").addEventListener("click", () => {
  const mode = profile.game?.config.mode;
  openSetup(supportsBot(mode) ? mode : "501", profile.game?.config, "bot");
});
setup.addEventListener("close", scheduleBot);
document.addEventListener("visibilitychange", scheduleBot);
for (const id of ["setup-mode", "setup-format", "player-count"]) {
  $(id).addEventListener("change", () => {
    renderSetupOptions();
    renderPlayerFields();
  });
}
$("handicap").addEventListener("change", renderPlayerFields);
$("cricket-scoring").addEventListener("change", renderSetupOptions);
$("clock-ring").addEventListener("change", renderSetupOptions);
$("clock-bull").addEventListener("change", renderSetupOptions);
$("match-sets").addEventListener("change", renderSetupOptions);
$("player-fields").addEventListener("input", () => {
  for (const input of $("player-fields").querySelectorAll("[data-player-name], [data-team-name]")) input.setCustomValidity("");
});

function distinctNames(fields, message) {
  const names = fields.map((input) => input.value.trim() || input.placeholder);
  const seen = new Set();
  for (const [index, name] of names.entries()) {
    const key = playerKey(name);
    if (seen.has(key)) {
      fields[index].setCustomValidity(message);
      fields[index].reportValidity();
      return null;
    }
    seen.add(key);
  }
  return names;
}

$("setup-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const playerFields = setupFields("player-name");
  const names = distinctNames(playerFields, "Chaque joueur doit avoir un nom distinct pour le classement.");
  if (!names) return;
  const mode = $("setup-mode").value;
  const format = $("setup-format").value;
  const teamSize = Number(format);
  if (format === "bot") {
    if (playerKey(names[0]) === playerKey(BOT_NAME)) {
      playerFields[0].setCustomValidity("Choisis un nom différent du bot.");
      playerFields[0].reportValidity();
      return;
    }
    names.push(BOT_NAME);
  }
  const config = {
    names,
    mode,
    doubleOut: $("double-out").checked,
    cricketScoring: mode === "cricket" ? $("cricket-scoring").value : "standard",
    clockRing: mode === "clock" ? $("clock-ring").value : "any",
    rounds: configurableRounds.includes(mode) ? $("setup-rounds").valueAsNumber : 10,
  };
  if (mode === "clock") config.clockBull = $("clock-bull").checked;
  const variant = variantOptions(mode, mode === "killer" ? names.length : $("variant-option").value);
  if (variant) config.variant = variant;
  if (teamSize) {
    const teamNames = distinctNames(setupFields("team-name"), "Choisissez un nom distinct pour chaque équipe.");
    if (!teamNames) return;
    config.teamSize = teamSize;
    config.teamNames = teamNames;
  }
  if (format === "bot") {
    config.bot = { scoring: $("bot-scoring").value, precision: $("bot-precision").value };
  }
  if (!$("match-fields").hidden) {
    config.match = { setsToWin: $("sets-to-win").valueAsNumber, legsToWin: $("legs-to-win").valueAsNumber };
  }
  const startingScores = setupFields(teamSize ? "team-score" : "start-score");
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
$("aim-choice").addEventListener("change", renderAim);
$("player-mode").addEventListener("change", () => renderPlayerProfile());
$("impact-mode").addEventListener("change", () => renderImpactMap());
$("impact-aim").addEventListener("change", () => renderImpactMap());
$("board").addEventListener("click", (event) => record(dartFromClick(event, $("board"))));
$("pass").addEventListener("click", () => record(null));
$("next-leg").addEventListener("click", () => editProfile(() => {
  if (!profile.game || !state.match?.intermission) return;
  const game = { ...profile.game, actions: [...profile.game.actions, { nextLeg: true }] };
  const next = evaluateGame(game);
  multiplier = 1;
  persist(saveGame(profile, game, next, Date.now()), next);
  renderRoute();
  if (view === "game") $("turn-title").focus();
}));
$("game-view").addEventListener("click", () => {
  if (profile.voice && profile.voiceLanguage === "en") announcer.prepareEnglish();
}, { capture: true });
$("voice-toggle").addEventListener("click", () => {
  const enabled = !profile.voice;
  const language = profile.voiceLanguage;
  if (enabled) announcer.say(language === "en" ? "Announcer on." : "Annonces vocales activées.", language);
  else announcer.stop();
  editProfile(() => {
    persist({ ...profile, voice: enabled }, state);
    renderRoute();
  });
});
$("voice-language").addEventListener("change", (event) => {
  const voiceLanguage = event.currentTarget.value;
  announcer.stop();
  if (voiceLanguage === "en" && profile.voice) announcer.prepareEnglish();
  editProfile(() => {
    persist({ ...profile, voiceLanguage }, state);
    renderRoute();
  });
});
$("voice-test").addEventListener("click", () => {
  const language = $("voice-language").value;
  announcer.say(visitAnnouncement({ change: 180 }, "x01", "501", language), language);
});
$("undo").addEventListener("click", () => editProfile(() => {
  if (!profile.game?.actions.length) return;
  announcer.stop();
  const game = { ...profile.game, actions: undoActions(profile.game) };
  const next = evaluateGame(game);
  persist(saveGame(profile, game, next, Date.now()), next);
  multiplier = 1;
  renderRoute();
  if (view === "game" && $("undo").disabled) $("turn-title").focus();
  announce(next.match?.intermission ? "Retour à la fin de manche." : "Dernière action annulée. Au tour de " + next.players[next.current].name + ".");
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
  camera.show(null);
  loadProfile(raw);
  if (setup.open) setup.close();
  if ($("details").open) $("details").close();
  if ($("player-profile").open) $("player-profile").close();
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

initModeCatalog();
initKeypad();
for (const [aim, label] of Object.entries(AIM_OPTIONS)) $("aim-choice").append(new Option(label, aim));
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
