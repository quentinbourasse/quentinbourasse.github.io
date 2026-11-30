export const BOT_NAME = "Bot";
export const BOT_LEVELS = { beginner: "Débutant", club: "Club", expert: "Expert" };
export const MATCH_LIMIT = 5;

export function supportsBot(mode) {
  return ["301", "501", "cricket"].includes(mode);
}

export function supportsSets(mode) {
  return supportsBot(mode) || mode === "701";
}

function validCount(count) {
  return Number.isInteger(count) && count >= 1 && count <= MATCH_LIMIT;
}

export function validMatchOptions(config) {
  const { mode, names, teamSize, bot, match } = config;
  return (bot === undefined || (bot && supportsBot(mode) && !teamSize && names.length === 2
    && names[1] === BOT_NAME && typeof bot.scoring === "string" && typeof bot.precision === "string"
    && Object.hasOwn(BOT_LEVELS, bot.scoring) && Object.hasOwn(BOT_LEVELS, bot.precision)))
    && (match === undefined || (match && supportsSets(mode) && (teamSize || names.length === 2)
      && validCount(match.setsToWin) && validCount(match.legsToWin)));
}

export function undoActions(game) {
  let index = game.actions.length;
  if (game.config.bot) {
    while (index > 0 && game.actions[index - 1]?.bot) index -= 1;
  }
  return game.actions.slice(0, Math.max(0, index - 1));
}

export function evaluateMatch(game, evaluateLeg) {
  const { config, actions } = game;
  const innings = [[]];
  for (const action of actions) {
    if (action?.nextLeg === true) innings.push([]);
    else innings.at(-1).push(action?.bot ?? action);
  }

  const { legsToWin, setsToWin } = config.match;
  const sets = [0, 0];
  const legs = [0, 0];
  const setScores = [];
  const journal = [];
  const totals = config.names.map(() => ({ darts: 0, turns: 0, points: 0, best: 0 }));

  for (const [index, throws] of innings.entries()) {
    const starter = index % config.names.length;
    const setNumber = setScores.length + 1;
    const legNumber = legs[0] + legs[1] + 1;
    const leg = evaluateLeg({ ...game, actions: throws }, starter);
    for (const turn of leg.journal) journal.push(turn);
    for (const [seat, player] of leg.players.entries()) {
      const total = totals[seat];
      total.darts += player.darts;
      total.turns += player.turns;
      total.points += player.points;
      total.best = Math.max(total.best, player.best);
    }

    const winner = leg.winners.length ? (config.teamSize ? leg.winners[0] % 2 : leg.winners[0]) : null;
    let setWon = false;
    if (winner !== null) {
      legs[winner] += 1;
      if (legs[winner] === legsToWin) {
        setWon = true;
        sets[winner] += 1;
        setScores.push([...legs]);
      }
    }

    const finished = sets.includes(setsToWin);
    if (finished || winner === null || index === innings.length - 1) {
      return {
        ...leg,
        players: leg.players.map((player, seat) => ({ ...player, ...totals[seat] })),
        journal,
        winners: finished ? leg.winners : [],
        match: {
          sets, legs, setScores, setNumber, legNumber, starter, winner, setWon,
          intermission: winner !== null && !finished,
          nextStarter: (index + 1) % config.names.length,
        },
      };
    }
    if (setWon) legs.fill(0);
  }
}
