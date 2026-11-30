import { evaluateGame, gameEnded, validConfig, validGame, winningTeams } from "./game.js";
import { collectImpacts, validImpacts } from "./impacts.js";

export const STORAGE_KEY = "darts-master:v1";
const BACKUP_FORMAT = "darts-master-history";
const BACKUP_VERSION = 1;

export function emptyProfile() {
  return { game: null, history: [], entry: "keypad", voice: false, voiceLanguage: "fr" };
}

function validResultTeams({ config, teams, winners }) {
  if (!config.teamSize) return teams === undefined;
  return Array.isArray(teams) && teams.length === 2
    && teams.every((team) => team && Number.isSafeInteger(team.value) && team.value >= 0
      && (config.mode !== "cricket"
        || (Number.isInteger(team.closedTargets) && team.closedTargets >= 0 && team.closedTargets <= 7))
      && (config.mode !== "170" || (Number.isSafeInteger(team.matchDarts) && team.matchDarts >= 0)))
    && winners.length === winningTeams(winners).length * config.teamSize;
}

function validResultMatch({ config, match, winners }) {
  if (!config.match) return match === undefined;
  if (!match || !Array.isArray(match.sets) || match.sets.length !== 2 || !Array.isArray(match.setScores)) return false;
  const { setsToWin, legsToWin } = config.match;
  const winningSide = config.teamSize ? winningTeams(winners)[0] : winners[0];
  const tally = [0, 0];
  for (const score of match.setScores) {
    if (!Array.isArray(score) || score.length !== 2 || !score.every((number) => Number.isInteger(number) && number >= 0 && number <= legsToWin)) {
      return false;
    }
    if (score[0] === score[1] || !score.includes(legsToWin)) return false;
    tally[score.indexOf(legsToWin)] += 1;
  }
  return tally.every((score, index) => score === match.sets[index] && score <= setsToWin)
    && tally[winningSide] === setsToWin && tally[1 - winningSide] < setsToWin
    && match.setScores.at(-1)?.[winningSide] === legsToWin;
}

function validResult(result) {
  return result && typeof result.id === "string" && result.id.length > 0 && result.id.length <= 80
    && validConfig(result.config)
    && typeof result.endedAt === "number" && Number.isFinite(new Date(result.endedAt).getTime())
    && Array.isArray(result.winners) && (result.winners.length > 0 || result.config.mode === "bobs27")
    && new Set(result.winners).size === result.winners.length
    && result.winners.every((index) => Number.isInteger(index)
      && index >= 0 && index < result.config.names.length)
    && validResultTeams(result)
    && validResultMatch(result)
    && Array.isArray(result.players) && result.players.length === result.config.names.length
    && result.players.every((player) => player && ["value", "darts", "points", "best"].every(
      (key) => Number.isSafeInteger(player[key]) && player[key] >= 0,
    ) && (player.turns === undefined || (Number.isSafeInteger(player.turns) && player.turns >= 0))
      && (player.closedTargets === undefined
        || (Number.isInteger(player.closedTargets) && player.closedTargets >= 0 && player.closedTargets <= 7)))
    && (result.impacts === undefined || validImpacts(result.impacts, result.players));
}

function restoreLastImpacts(history, game) {
  const last = history.find((result) => result.id === game?.id && result.impacts === undefined);
  if (!last || last.config.mode !== game.config.mode || last.players.length !== game.config.names.length
    || last.config.names.some((name, index) => name !== game.config.names[index])) return history;
  const state = evaluateGame(game);
  if (!gameEnded(state)) return history;
  const impacts = collectImpacts(last.players.length, state.journal);
  if (!validImpacts(impacts, last.players)) return history;
  return history.map((result) => result === last ? { ...result, impacts } : result);
}

export function decodeProfile(raw) {
  if (raw === null) return { profile: emptyProfile(), damaged: false };
  try {
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
      return { profile: emptyProfile(), damaged: true };
    }
    const game = validGame(saved.game) ? saved.game : null;
    const history = Array.isArray(saved.history) ? saved.history.filter(validResult) : [];
    const entry = ["board", "camera"].includes(saved.entry) ? saved.entry : "keypad";
    return {
      profile: { game, history: restoreLastImpacts(history, game), entry, voice: saved.voice === true, voiceLanguage: saved.voiceLanguage === "en" ? "en" : "fr" },
      damaged: game !== saved.game || !Array.isArray(saved.history) || history.length !== saved.history.length,
    };
  } catch {
    return { profile: emptyProfile(), damaged: true };
  }
}

export function saveGame(profile, game, state, endedAt) {
  let history = profile.history;
  const previous = history.find((result) => result.id === game.id);
  if (gameEnded(state)) {
    const { id, config } = game;
    const players = state.players.map(({ value, darts, points, best, turns, marks }) => ({
      value, darts, points, best, turns,
      ...(state.family === "cricket" && !state.teams && { closedTargets: marks.filter((mark) => mark === 3).length }),
    }));
    const impacts = collectImpacts(players.length, state.journal);
    const result = { id, config, players, impacts, winners: state.winners, endedAt: previous?.endedAt ?? endedAt };
    if (state.match) {
      result.match = { sets: state.match.sets, setScores: state.match.setScores };
    }
    if (state.teams) {
      result.teams = state.teams.map(({ value, marks, matchDarts }) => ({
        value,
        ...(state.family === "cricket" && { closedTargets: marks.filter((mark) => mark === 3).length }),
        ...(config.mode === "170" && { matchDarts }),
      }));
    }
    history = [result, ...history.filter((item) => item.id !== id)];
  } else if (previous) {
    history = history.filter((result) => result.id !== game.id);
  }
  return { ...profile, game, history };
}

export function encodeBackup(history) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, history });
}

export function decodeBackup(raw) {
  const backup = JSON.parse(raw);
  if (backup?.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION
    || !Array.isArray(backup.history) || !backup.history.every(validResult)) {
    throw new Error("Invalid backup");
  }
  return backup.history;
}

export function mergeHistory(current, imported, unfinishedGameId) {
  const byId = new Map(current.map((result) => [result.id, result]));
  for (const result of imported) {
    if (result.id !== unfinishedGameId && !byId.has(result.id)) byId.set(result.id, result);
  }
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt);
}
