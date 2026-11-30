export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25];
export const FREE_ROUNDS = { min: 1, max: 30 };
export const STARTING_SCORE = { min: 2, max: 1001 };
export const CRICKET_SCORING = { standard: "Avec points", none: "Sans points", cutthroat: "Cut-Throat" };
export const CLOCK_RINGS = { any: "Tous les segments", double: "Doubles uniquement", triple: "Triples uniquement" };
export const MODES = {
  "501": { title: "501", family: "x01" },
  "301": { title: "301", family: "x01" },
  cricket: { title: "Cricket", family: "cricket" },
  clock: { title: "Tour de l’horloge", family: "clock" },
  free: { title: "Score libre", family: "free" },
};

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

export function validConfig(config) {
  return config && typeof config.mode === "string" && Object.hasOwn(MODES, config.mode)
    && Array.isArray(config.names) && config.names.length >= 1 && config.names.length <= 6
    && config.names.every((name) => typeof name === "string" && name.trim() && name.length <= 24)
    && typeof config.doubleOut === "boolean"
    && integerInRange(config.rounds, FREE_ROUNDS)
    && (config.cricketScoring === undefined ? typeof config.cricketPoints === "boolean"
      : typeof config.cricketScoring === "string" && Object.hasOwn(CRICKET_SCORING, config.cricketScoring))
    && (config.cricketScoring !== "cutthroat" || config.names.length >= 2)
    && (config.clockRing === undefined
      || (typeof config.clockRing === "string" && Object.hasOwn(CLOCK_RINGS, config.clockRing)))
    && (config.startingScores === undefined
      || (MODES[config.mode].family === "x01" && Array.isArray(config.startingScores)
        && config.startingScores.length === config.names.length
        && config.startingScores.every((score) => integerInRange(score, STARTING_SCORE))));
}

export function validGame(game) {
  return game && typeof game.id === "string" && game.id.length > 0 && game.id.length <= 80
    && typeof game.startedAt === "number" && Number.isFinite(new Date(game.startedAt).getTime())
    && validConfig(game.config) && Array.isArray(game.actions)
    && game.actions.every((action) => action === null || validDart(action));
}

function scoreCricketDart(player, players, dart, scoring) {
  const target = CRICKET_TARGETS.indexOf(dart[0]);
  if (target === -1) return 0;
  const added = Math.min(3 - player.marks[target], dart[1]);
  player.marks[target] += added;
  player.points += added;
  const extra = (dart[1] - added) * dart[0];
  if (!extra || scoring === "none") return 0;

  const open = players.filter((opponent) => opponent !== player && opponent.marks[target] < 3);
  if (!open.length) return 0;
  if (scoring === "cutthroat") {
    for (const opponent of open) opponent.value += extra;
    return extra * open.length;
  }
  player.value += extra;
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
  const { config, actions } = game;
  const family = MODES[config.mode].family;
  const scoring = cricketScoring(config);
  const startingValue = family === "x01" ? Number(config.mode) : family === "clock" ? 1 : 0;
  const players = config.names.map((name, index) => ({
    name, value: config.startingScores?.[index] ?? startingValue, marks: CRICKET_TARGETS.map(() => 0),
    darts: 0, turns: 0, points: 0, best: 0, closedAt: null,
  }));
  const state = { family, players, current: 0, round: 1, darts: [], journal: [], winners: [] };
  let startOfTurn = players[0].value;
  let startOfTurnMarks = 0;
  let cricketTurnPoints = 0;

  for (const [actionIndex, action] of actions.entries()) {
    if (state.winners.length) break;
    const player = players[state.current];
    let bust = false;
    if (action !== null) {
      const [segment, multiplier] = action;
      const score = segment * multiplier;
      state.darts.push(action);
      player.darts += 1;

      if (family === "x01") {
        const remaining = player.value - score;
        bust = remaining < 0 || (config.doubleOut
          && (remaining === 1 || (remaining === 0 && multiplier !== 2)));
        player.value = bust ? startOfTurn : remaining;
        if (player.value === 0) state.winners = [state.current];
      } else if (family === "cricket") {
        cricketTurnPoints += scoreCricketDart(player, players, action, scoring);
        if (player.closedAt === null && player.marks.every((marks) => marks === 3)) player.closedAt = actionIndex;
        const winner = cricketWinner(players, state.current, scoring);
        if (winner !== -1) state.winners = [winner];
      } else if (family === "clock") {
        if (hitsClockTarget(player.value, segment, multiplier, config.clockRing)) player.value += 1;
        if (player.value === 22) state.winners = [state.current];
      } else {
        player.value += score;
      }
    }

    if (action === null || state.darts.length === 3 || bust || state.winners.length) {
      const change = family === "cricket" ? cricketTurnPoints
        : family === "x01" ? startOfTurn - player.value : player.value - startOfTurn;
      const marks = family === "cricket" ? player.points - startOfTurnMarks : 0;
      player.turns += 1;
      if (family === "x01" || family === "free") {
        player.points += change;
      }
      player.best = Math.max(player.best, family === "cricket" ? marks : change);
      state.journal.push({
        playerIndex: state.current, round: state.round, darts: state.darts, bust, change, marks,
      });
      if (state.winners.length) {
        state.darts = [];
        break;
      }

      state.current = (state.current + 1) % players.length;
      if (state.current === 0) state.round += 1;
      if (family === "free" && state.round > config.rounds) {
        const max = Math.max(...players.map((entry) => entry.value));
        state.winners = players.flatMap((entry, index) => entry.value === max ? [index] : []);
        state.round = config.rounds;
      }
      state.darts = [];
      startOfTurn = players[state.current].value;
      startOfTurnMarks = players[state.current].points;
      cricketTurnPoints = 0;
    }
  }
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
