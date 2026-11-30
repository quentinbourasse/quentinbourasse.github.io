import { MODES, winningTeams } from "./game.js";
import { addCounts } from "./impacts.js";
import { playerKey } from "./leaderboard.js";

export function playerDirectory(history) {
  const players = new Map();
  for (const { config } of history) {
    for (const name of config.bot ? config.names.slice(0, 1) : config.names) {
      const key = playerKey(name);
      if (!players.has(key)) players.set(key, name);
    }
  }
  return [...players].sort((a, b) => a[1].localeCompare(b[1], "fr"));
}

const otherUnits = {
  clock: "cibles", baseball: "courses", killer: "vies retirées", knockout: "cibles",
  morpion: "cases", prisoner: "fléchettes libérées",
};

export function playerStats(history, key, mode = "") {
  const stats = { games: 0, wins: 0, losses: 0, draws: 0, solo: 0, darts: 0, zones: {}, aims: {} };
  const modes = new Set();
  const averages = {};
  for (const result of history) {
    const { config, winners, players, impacts } = result;
    const seats = config.names.flatMap((name, index) =>
      (!config.bot || index === 0) && playerKey(name) === key ? [index] : []);
    if (!seats.length) continue;
    modes.add(config.mode);
    if (mode && mode !== config.mode) continue;
    stats.games += 1;
    const winner = seats.some((index) => winners.includes(index));
    const tie = (config.teamSize ? winningTeams(winners).length : winners.length) > 1;
    if (config.names.length === 1) stats.solo += 1;
    else if (!winner) stats.losses += 1;
    else if (tie) stats.draws += 1;
    else stats.wins += 1;

    const family = MODES[config.mode].family;
    const unit = family === "cricket" ? "marques"
      : mode ? otherUnits[mode] ?? "points"
      : ["x01", "free"].includes(family) ? "points" : null;
    for (const index of seats) {
      const player = players[index];
      stats.darts += player.darts;
      if (unit && player.turns > 0) {
        const average = averages[unit] ??= { points: 0, turns: 0, best: 0 };
        average.points += player.points;
        average.turns += player.turns;
        average.best = Math.max(average.best, player.best);
      }
      if (impacts) {
        addCounts(stats.zones, impacts[index].zones);
        for (const [aim, counts] of Object.entries(impacts[index].aims ?? {})) {
          addCounts(stats.aims[aim] ??= {}, counts);
        }
      }
    }
  }
  return { ...stats, modes, averages };
}

export function impactSelection(stats, aim) {
  if (!aim) return stats.zones;
  if (aim === "20") {
    const twenties = { ...stats.aims[20] };
    addCounts(twenties, stats.aims.D20 ?? {});
    return twenties;
  }
  if (aim !== "double") return stats.aims[aim] ?? {};
  const doubles = {};
  for (const [key, counts] of Object.entries(stats.aims)) {
    if (key !== "20") addCounts(doubles, counts);
  }
  return doubles;
}
