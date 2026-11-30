import { evaluateVariant, variantConfigValid, VARIANT_MODES, x01Bust } from "./variants.js";
import { evaluateMatch, validMatchOptions } from "./match.js";
import { validAim } from "./impacts.js";

export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25];
export const FREE_ROUNDS = { min: 1, max: 30 };
export const STARTING_SCORE = { min: 2, max: 1001 };
export const CRICKET_SCORING = { standard: "Avec points", none: "Sans points", cutthroat: "Cut-Throat" };
export const CLOCK_RINGS = { any: "Tous les segments", double: "Doubles uniquement", triple: "Triples uniquement" };
export const DEFAULT_TEAM_NAMES = ["Équipe A", "Équipe B"];
export const MODES = {
  "501": { title: "501", family: "x01" },
  "301": { title: "301", family: "x01" },
  "701": { title: "701", family: "x01" },
  cricket: { title: "Cricket", family: "cricket" },
  clock: { title: "Tour de l’horloge", family: "clock" },
  free: { title: "Score libre", family: "free" },
  ...Object.fromEntries(Object.entries(VARIANT_MODES)
    .map(([mode, definition]) => [mode, { ...definition, family: "variant" }])),
};

export const MODE_ORDER = ["501", "301", "701", "cricket", "clock", "free",
  ...Object.keys(VARIANT_MODES).filter((mode) => mode !== "170"), "170"];

export function gameEnded(state) {
  return Boolean(state && (state.completed || state.winners.length));
}

export function clockGoal(config) {
  return config.clockBull === false ? 20 : 21;
}

export function validDart(dart) {
  if (!Array.isArray(dart) || dart.length !== 2) return false;
  const [segment, multiplier] = dart;
  if (segment === 0) return multiplier === 1;
  if (segment === 25) return multiplier === 1 || multiplier === 2;
  return Number.isInteger(segment) && segment >= 1 && segment <= 20
    && Number.isInteger(multiplier) && multiplier >= 1 && multiplier <= 3;
}

export function dartLabel([segment, multiplier]) {
  if (segment === 0) return "Manqué";
  if (segment === 25) return multiplier === 2 ? "Bull 50" : "Bull 25";
  return ["S", "D", "T"][multiplier - 1] + segment;
}

export function createGame(config, id, startedAt) {
  return { id, startedAt, config, actions: [] };
}

export function cricketScoring(config) {
  return config.cricketScoring ?? (config.cricketPoints ? "standard" : "none");
}

function integerInRange(value, { min, max }) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function validName(name) {
  return typeof name === "string" && name.trim() && name.length <= 24;
}

function validTeams(config) {
  if (config.teamSize === undefined) return config.teamNames === undefined;
  return [2, 3].includes(config.teamSize) && config.names.length === config.teamSize * 2
    && Array.isArray(config.teamNames) && config.teamNames.length === 2 && config.teamNames.every(validName);
}

export function teamIndex(playerIndex) {
  return playerIndex % 2;
}

export function winningTeams(winners) {
  return [...new Set(winners.map(teamIndex))];
}

export function validConfig(config) {
  return config && typeof config.mode === "string" && Object.hasOwn(MODES, config.mode)
    && Array.isArray(config.names) && config.names.length >= 1 && config.names.length <= 6
    && config.names.every(validName)
    && validTeams(config)
    && validMatchOptions(config)
    && variantConfigValid(config)
    && typeof config.doubleOut === "boolean"
    && integerInRange(config.rounds, FREE_ROUNDS)
    && (config.cricketScoring === undefined ? typeof config.cricketPoints === "boolean"
      : typeof config.cricketScoring === "string" && Object.hasOwn(CRICKET_SCORING, config.cricketScoring))
    && (config.cricketScoring !== "cutthroat" || config.names.length >= 2)
    && (config.clockRing === undefined
      || (typeof config.clockRing === "string" && Object.hasOwn(CLOCK_RINGS, config.clockRing)))
    && (config.clockBull === undefined || typeof config.clockBull === "boolean")
    && (config.startingScores === undefined
      || (MODES[config.mode].family === "x01" && Array.isArray(config.startingScores)
        && config.startingScores.length === (config.teamSize ? 2 : config.names.length)
        && config.startingScores.every((score) => integerInRange(score, STARTING_SCORE))));
}

function validAction(action, config) {
  if (action === null || validDart(action)) return true;
  if (!action || typeof action !== "object" || Array.isArray(action)) return false;
  if (config.match && action.nextLeg === true) return true;
  if (config.bot && validDart(action.bot)) return true;
  if (validDart(action.dart) && validAim(action.aim)) return true;
  return config.mode === "morpion" && Number.isInteger(action.cell) && action.cell >= 0 && action.cell < 9;
}

export function validGame(game) {
  return game && typeof game.id === "string" && game.id.length > 0 && game.id.length <= 80
    && typeof game.startedAt === "number" && Number.isFinite(new Date(game.startedAt).getTime())
    && validConfig(game.config) && Array.isArray(game.actions)
    && game.actions.every((action) => validAction(action, game.config));
}

function scoreCricketDart(side, sides, player, dart, scoring) {
  const target = CRICKET_TARGETS.indexOf(dart[0]);
  if (target === -1) return 0;
  const added = Math.min(3 - side.marks[target], dart[1]);
  side.marks[target] += added;
  player.points += added;
  const extra = (dart[1] - added) * dart[0];
  if (!extra || scoring === "none") return 0;

  const open = sides.filter((opponent) => opponent !== side && opponent.marks[target] < 3);
  if (!open.length) return 0;
  if (scoring === "cutthroat") {
    for (const opponent of open) opponent.value += extra;
    return extra * open.length;
  }
  side.value += extra;
  return extra;
}

function cricketWinner(players, current, scoring) {
  const player = players[current];
  if (scoring !== "cutthroat") {
    return player.closedAt !== null && players.every((opponent) => player.value >= opponent.value)
      ? current : -1;
  }

  const lowest = Math.min(...players.map((opponent) => opponent.value));
  let winner = -1;
  for (const [index, opponent] of players.entries()) {
    if (opponent.value !== lowest || opponent.closedAt === null) continue;
    if (winner === -1 || opponent.closedAt < players[winner].closedAt) winner = index;
  }
  return winner;
}

function hitsClockTarget(value, segment, multiplier, ring) {
  if (value === 21) return segment === 25 && (ring !== "double" || multiplier === 2);
  if (segment !== value) return false;
  if (ring === "double") return multiplier === 2;
  if (ring === "triple") return multiplier === 3;
  return true;
}

export function evaluateGame(game) {
  if (game.config.match) return evaluateMatch(game, evaluateLeg);
  if (game.config.bot) return evaluateLeg({ ...game, actions: game.actions.map((action) => action?.bot ?? action) });
  return evaluateLeg(game);
}

function evaluateLeg(game, starter = 0) {
  const { config, actions } = game;
  const family = MODES[config.mode].family;
  if (family === "variant") return evaluateVariant(game, teamIndex);
  const scoring = cricketScoring(config);
  const startingValue = family === "x01" ? Number(config.mode) : family === "clock" ? 1 : 0;
  const side = (name, index) => ({
    name, value: config.startingScores?.[index] ?? startingValue,
    marks: CRICKET_TARGETS.map(() => 0), closedAt: null,
  });
  const teams = config.teamSize ? config.teamNames.map(side) : null;
  const players = config.names.map((name, index) => ({
    ...(teams ? { name, value: 0, marks: [] } : side(name, index)),
    darts: 0, turns: 0, points: 0, best: 0,
  }));
  const sides = teams ?? players;
  const sideOf = teams ? teamIndex : (index) => index;
  const state = { family, players, teams, current: starter, round: 1, darts: [], journal: [], winners: [] };
  let winners = [];
  let startOfTurn = sides[sideOf(starter)].value;
  let startOfTurnMarks = 0;
  let cricketTurnPoints = 0;
  let aims = [];

  for (const [actionIndex, action] of actions.entries()) {
    if (winners.length) break;
    const player = players[state.current];
    const currentSide = sideOf(state.current);
    const competitor = sides[currentSide];
    let bust = false;
    if (action !== null) {
      const dart = action.dart ?? action;
      const [segment, multiplier] = dart;
      const score = segment * multiplier;
      if (action.dart) aims[state.darts.length] = action.aim;
      state.darts.push(dart);
      player.darts += 1;

      if (family === "x01") {
        const remaining = competitor.value - score;
        bust = x01Bust(remaining, config.doubleOut, multiplier);
        competitor.value = bust ? startOfTurn : remaining;
        if (competitor.value === 0) winners = [currentSide];
      } else if (family === "cricket") {
        cricketTurnPoints += scoreCricketDart(competitor, sides, player, action, scoring);
        if (competitor.closedAt === null && competitor.marks.every((marks) => marks === 3)) {
          competitor.closedAt = actionIndex;
        }
        const winner = cricketWinner(sides, currentSide, scoring);
        if (winner !== -1) winners = [winner];
      } else if (family === "clock") {
        if (hitsClockTarget(competitor.value, segment, multiplier, config.clockRing)) {
          competitor.value += 1;
          player.points += 1;
        }
        if (competitor.value > clockGoal(config)) winners = [currentSide];
      } else {
        competitor.value += score;
      }
    }

    if (action === null || state.darts.length === 3 || bust || winners.length) {
      const change = family === "cricket" ? cricketTurnPoints
        : family === "x01" ? startOfTurn - competitor.value : competitor.value - startOfTurn;
      const marks = family === "cricket" ? player.points - startOfTurnMarks : 0;
      player.turns += 1;
      if (family === "x01" || family === "free") {
        player.points += change;
      }
      player.best = Math.max(player.best, family === "cricket" ? marks : change);
      state.journal.push({
        playerIndex: state.current, round: state.round, darts: state.darts, bust, change, marks,
        ...(aims.length > 0 && { aims }),
      });
      if (winners.length) {
        state.darts = [];
        break;
      }

      state.current = (state.current + 1) % players.length;
      if (state.current === starter) state.round += 1;
      if (family === "free" && state.round > config.rounds) {
        const max = Math.max(...sides.map((entry) => entry.value));
        winners = sides.flatMap((entry, index) => entry.value === max ? [index] : []);
        state.round = config.rounds;
      }
      state.darts = [];
      aims = [];
      startOfTurn = sides[sideOf(state.current)].value;
      startOfTurnMarks = players[state.current].points;
      cricketTurnPoints = 0;
    }
  }
  state.winners = teams ? players.flatMap((_, index) => winners.includes(teamIndex(index)) ? [index] : []) : winners;
  return state;
}

const segments = Array.from({ length: 20 }, (_, index) => 20 - index);
const scoringDarts = [
  ...segments.flatMap((segment) => [3, 2, 1].map((multiplier) => [segment, multiplier])),
  [25, 2], [25, 1],
].sort((a, b) => b[0] * b[1] - a[0] * a[1]);
const doubles = [20, 16, 18, 12, 10, 8, 4, 25, ...segments.filter(
  (segment) => ![20, 16, 18, 12, 10, 8, 4].includes(segment),
)].map((segment) => [segment, 2]);

export function checkout(remaining, dartsLeft, doubleOut) {
  if (remaining < 1 || remaining > dartsLeft * 60) return [];
  const finishes = doubleOut ? doubles : scoringDarts;
  for (let count = 1; count <= dartsLeft; count += 1) {
    for (const last of finishes) {
      const rest = remaining - last[0] * last[1];
      if (count === 1 && rest === 0) return [last];
      if (count < 2 || rest < count - 1 || rest > (count - 1) * 60) continue;
      for (const first of scoringDarts) {
        const next = rest - first[0] * first[1];
        if (count === 2 && next === 0) return [first, last];
        if (count === 3 && next > 0 && next <= 60) {
          const second = scoringDarts.find(([segment, multiplier]) => segment * multiplier === next);
          if (second) return [first, second, last];
        }
      }
    }
  }
  return [];
}

