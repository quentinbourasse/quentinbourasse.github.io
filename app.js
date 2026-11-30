import {
  checkout, CLOCK_RINGS, CRICKET_SCORING, CRICKET_TARGETS, createGame, DEFAULT_TEAM_NAMES,
  cricketScoring, dartLabel, evaluateGame, MODES, STARTING_SCORE, teamIndex, winningTeams,
} from "./game.js";
import {
  decodeBackup, decodeProfile, emptyProfile, encodeBackup, mergeHistory, saveGame, STORAGE_KEY,
} from "./storage.js";
import { dartFromClick, drawBoard } from "./board.js";
import { createCameraInput } from "./camera.js";
import { buildLeaderboard, playerKey } from "./leaderboard.js";

const $ = (id) => document.getElementById(id);
const setup = $("setup");
const camera = createCameraInput(record);
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const numberFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const marksSymbols = ["·", "/", "×", "✓"];
const routes = { "#partie": "game", "#historique": "history", "#classement": "ranking", "#regles": "rules" };
const views = ["home", "game", "history", "ranking", "rules"];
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
let setupTeamNames = [];
let setupTeamScores = [];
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
  for (const name of views) $(name + "-view").hidden = name !== view;
  for (const link of document.querySelectorAll("[data-nav]")) {
    const active = link.dataset.nav === view || (link.dataset.nav === "play" && ["home", "game"].includes(view));
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (view === "home") renderHome();
  if (view === "game") renderGame();
  else camera.show(null);
  if (view === "history") renderHistory();
  if (view === "ranking") renderRanking();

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
  const teamSize = Number($("setup-format").value);
  const count = Number($("player-count").value);
  const individualField = (_, index) => {
    const field = element("div", "player-field");
    field.append(playerNameField(index, "Nom du joueur " + (index + 1)));
    if (handicap) field.append(startingScoreField("Départ du joueur " + (index + 1), mode, setupScores[index], index, "startScore"));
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
  const teamSize = Number($("setup-format").value);
  $("player-count-field").hidden = Boolean(teamSize);
  $("team-order").hidden = !teamSize;
  $("team-third").hidden = teamSize !== 3;
  $("handicap-label").textContent = teamSize ? "Score de départ par équipe" : "Score de départ par joueur";
  const solo = !teamSize && Number($("player-count").value) < 2;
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
}

function openSetup(mode, config = profile.game?.config) {
  setupGame = profile.game;
  setupNames = config ? [...config.names] : [];
  const savedScores = config?.mode === mode ? config.startingScores ?? [] : [];
  setupScores = config?.teamSize ? [] : [...savedScores];
  setupTeamScores = config?.teamSize ? [...savedScores] : [];
  setupTeamNames = config?.teamNames ? [...config.teamNames] : [];
  $("player-fields").replaceChildren();
  $("setup-mode").value = mode;
  $("setup-format").value = config?.teamSize ?? "";
  $("player-count").value = config?.names.length ?? (mode === "clock" || mode === "free" ? 1 : 2);
  $("double-out").checked = config && MODES[config.mode].family === "x01" ? config.doubleOut : mode !== "301";
  $("handicap").checked = savedScores.length > 0;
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

function scoreboardValue(side, config) {
  if (state.family === "cricket" && cricketScoring(config) === "none") {
    return side.marks.filter((marks) => marks === 3).length + " / 7";
  }
  if (state.family !== "clock") return side.value;
  if (side.value === 22) return "✓";
  return side.value === 21 ? "Bull" : side.value;
}

function resultWinners(config, winners) {
  return config.teamSize ? winningTeams(winners) : winners;
}

function resultNames(config, winners) {
  const names = config.teamNames ?? config.names;
  return resultWinners(config, winners).map((index) => names[index]);
}

function renderScoreboard() {
  const { config } = profile.game;
  const list = element("ul", "players-list");
  const current = state.teams ? teamIndex(state.current) : state.current;
  const winners = resultWinners(config, state.winners);
  const tied = winners.length > 1;
  (state.teams ?? state.players).forEach((side, index) => {
    const active = current === index && !winners.length;
    const winner = winners.includes(index);
    const row = element("li", "player-score" + (active ? " active" : "") + (winner ? " winner" : ""));
    const info = element("div");
    info.append(element("div", "player-name", side.name));
    const identity = state.teams ? "" : "Joueur " + (index + 1);
    let label = active ? (state.teams ? "À jouer · " + state.players[state.current].name : "À jouer")
      : winner ? (tied ? "Égalité" : "Victoire") : identity;
    if (config.startingScores) label += (label ? " · " : "") + "Départ " + config.startingScores[index];
    if (label) info.append(element("small", "", label));
    if (state.teams) {
      const members = config.names.filter((_, memberIndex) => teamIndex(memberIndex) === index);
      info.append(element("small", "team-members", members.join(" · ")));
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
  if (entry === "board" && !drawBoard($("board"), target)) entry = "keypad";
  $("keypad").hidden = entry !== "keypad";
  $("board-entry").hidden = entry !== "board";
  $("camera-entry").hidden = entry !== "camera";
  const useCamera = view === "game" && entry === "camera";
  camera.show(useCamera ? {
    id: profile.game.id, turn: state.journal.length, actions: profile.game.actions,
  } : null);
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

function gameSettings(config) {
  const family = MODES[config.mode].family;
  const format = config.teamSize ? config.teamSize + " contre " + config.teamSize + " · " : "";
  if (family === "x01") {
    const finish = config.doubleOut ? "Double de finition" : "Finition libre";
    return format + finish + (config.startingScores ? " · Handicap" : "");
  }
  if (family === "cricket") return format + CRICKET_SCORING[cricketScoring(config)];
  if (family === "free") return format + config.rounds + (config.rounds === 1 ? " tour par joueur" : " tours par joueur");
  return format + CLOCK_RINGS[config.clockRing ?? "any"];
}

function summaryLabel(family, player) {
  if (family === "cricket") return player.points + " marques";
  if (family === "clock") return Math.min(player.value - 1, 21) + " / 21 cibles";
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
  return summaryLabel(family, team);
}

function renderGame() {
  const { config, actions } = profile.game;
  const ended = state.winners.length > 0;
  const player = state.players[state.current];
  const side = state.teams?.[teamIndex(state.current)] ?? player;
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
    camera.show(null);
    const names = resultNames(config, state.winners);
    if (names.length > 1) $("winner-title").textContent = "Égalité · " + names.join(", ");
    else $("winner-title").textContent = state.teams ? "Victoire · " + names[0] : names[0] + " remporte la partie";
    const first = state.winners[0];
    const winnerTeam = teamIndex(first);
    $("winner-detail").textContent = state.teams
      ? teamSummary(config, state.teams[winnerTeam], winnerTeam)
      : summaryLabel(state.family, state.players[first]);
    $("end-stats-grid").replaceChildren(...resultStats(config, state.players, state.winners));
    return;
  }

  $("turn-title").textContent = player.name;
  const round = state.family === "free" ? "Tour " + state.round + " / " + config.rounds : "Tour " + state.round;
  $("turn-round").textContent = state.teams ? round + " · " + side.name : round;
  const slots = Array.from({ length: 3 }, (_, index) => {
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
  }
  $("turn-hint").textContent = hint;
  const lastTurn = state.journal.at(-1);
  const justBusted = !state.darts.length && lastTurn?.bust;
  $("bust-notice").hidden = !justBusted;
  $("bust-notice").textContent = justBusted ? "Volée de " + state.players[lastTurn.playerIndex].name + " annulée." : "";
  renderEntry(target);
}

function record(dart, expectedActions) {
  multiplier = 1;
  renderMultiplier();
  return editProfile(() => {
    if (expectedActions && profile.game?.actions !== expectedActions) return false;
    return recordDart(dart);
  });
}

function recordDart(dart) {
  if (!profile.game || state.winners.length) return false;
  const previous = state.current;
  const turnsBefore = state.journal.length;
  const game = { ...profile.game, actions: [...profile.game.actions, dart] };
  const next = evaluateGame(game);
  persist(saveGame(profile, game, next, Date.now()), next);
  renderRoute();
  if (next.winners.length) {
    if (view === "game") $("winner-title").focus();
    return true;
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
    const format = config.teamSize ? " · " + config.teamSize + "v" + config.teamSize : "";
    const outcome = (names.length > 1 ? "Égalité · " : "") + names.join(", ");
    row.append(element("strong", "", MODES[config.mode].title + format), element("span", "", outcome), time);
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
    card.append(element("span", "podium-rank", position), element("strong", "podium-name", player.name),
      element("span", "podium-wins", player.wins + " " + label));
    return card;
  });
  $("podium").replaceChildren(...podium);
  $("podium").dataset.count = podium.length;
  const rows = ranking.map((player, index) => {
    const row = element("tr");
    const name = element("th", "", player.name);
    name.scope = "row";
    row.append(element("td", "rank-number", index + 1), name, element("td", "rank-wins", player.wins),
      element("td", "", player.games), element("td", "", player.streak));
    return row;
  });
  $("ranking-rows").replaceChildren(...rows);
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
        metrics.push(["Points restants", player.value]);
      }
      metrics.push(["Points marqués", player.points], ["Moyenne par 3 fléchettes", average], ["Meilleure volée", player.best + " pts"]);
    } else if (family === "cricket") {
      const scoring = cricketScoring(config);
      if (!config.teamSize && scoring !== "none") {
        metrics.push([scoring === "cutthroat" ? "Points de pénalité" : "Points marqués", player.value]);
      }
      const closed = player.closedTargets ?? player.marks?.filter((mark) => mark === 3).length;
      if (!config.teamSize && closed !== undefined) metrics.push(["Cibles fermées", closed + " / 7"]);
      metrics.push(["Marques validées", player.points], ["Marques par 3 fléchettes", average]);
      if (player.turns !== undefined) metrics.push(["Meilleure volée", player.best + " marque(s)"]);
    } else {
      const hit = config.teamSize ? player.points : Math.min(player.value - 1, 21);
      const accuracy = player.darts ? numberFormat.format(100 * hit / player.darts) + " %" : "—";
      metrics.push(["Cibles validées", config.teamSize ? hit : hit + " / 21"], ["Précision", accuracy]);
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
  const { config, players, teams, winners } = result;
  $("details-title").textContent = MODES[config.mode].title + " · Résultat";
  const replay = button("Rejouer ce mode", "button primary", () => {
    $("details").close();
    openSetup(config.mode, config);
  });
  const teamResults = teams?.map((team, index) => {
    const row = element("div", "team-result");
    row.append(element("strong", "", config.teamNames[index]), element("span", "", teamSummary(config, team, index)));
    return row;
  }) ?? [];
  $("details-content").replaceChildren(
    element("p", "turn-hint", dateFormat.format(result.endedAt) + " · " + gameSettings(config)),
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
    const unfinished = profile.game && !state.winners.length ? profile.game.id : undefined;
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
for (const id of ["setup-mode", "setup-format", "player-count"]) {
  $(id).addEventListener("change", () => {
    renderSetupOptions();
    renderPlayerFields();
  });
}
$("handicap").addEventListener("change", renderPlayerFields);
$("cricket-scoring").addEventListener("change", renderSetupOptions);
$("clock-ring").addEventListener("change", renderSetupOptions);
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
  const names = distinctNames(setupFields("player-name"), "Chaque joueur doit avoir un nom distinct pour le classement.");
  if (!names) return;
  const mode = $("setup-mode").value;
  const teamSize = Number($("setup-format").value);
  const config = {
    names,
    mode,
    doubleOut: $("double-out").checked,
    cricketScoring: mode === "cricket" ? $("cricket-scoring").value : "standard",
    clockRing: mode === "clock" ? $("clock-ring").value : "any",
    rounds: mode === "free" ? $("setup-rounds").valueAsNumber : 10,
  };
  if (teamSize) {
    const teamNames = distinctNames(setupFields("team-name"), "Choisissez un nom distinct pour chaque équipe.");
    if (!teamNames) return;
    config.teamSize = teamSize;
    config.teamNames = teamNames;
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
$("board").addEventListener("click", (event) => record(dartFromClick(event, $("board"))));
$("pass").addEventListener("click", () => record(null));
$("undo").addEventListener("click", () => editProfile(() => {
  if (!profile.game?.actions.length) return;
  const game = { ...profile.game, actions: profile.game.actions.slice(0, -1) };
  const next = evaluateGame(game);
  persist(saveGame(profile, game, next, Date.now()), next);
  multiplier = 1;
  renderRoute();
  if (view === "game" && $("undo").disabled) $("turn-title").focus();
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
