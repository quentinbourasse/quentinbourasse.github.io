import { winningTeams } from "./game.js";

export function playerKey(name) {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr-FR");
}

export function buildLeaderboard(history) {
  const players = new Map();
  const games = [...history].reverse().sort((a, b) => a.endedAt - b.endedAt);
  for (const { config, winners } of games) {
    if (config.names.length < 2 || config.bot) continue;
    const tied = (config.teamSize ? winningTeams(winners).length : winners.length) > 1;
    const winningPlayers = new Set(winners.map((index) => playerKey(config.names[index])));
    const participants = new Map(config.names.map((name) => [playerKey(name), name]));
    for (const [key, name] of participants) {
      const row = players.get(key) ?? { name, wins: 0, games: 0, streak: 0 };
      row.name = name;
      row.games += 1;
      if (!tied && winningPlayers.has(key)) {
        row.wins += 1;
        row.streak += 1;
      } else {
        row.streak = 0;
      }
      players.set(key, row);
    }
  }
  return [...players.values()].sort((a, b) => b.wins - a.wins
    || b.wins * a.games - a.wins * b.games
    || a.name.localeCompare(b.name, "fr"));
}
