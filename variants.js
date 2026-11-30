const NUMBERS = Array.from({ length: 20 }, (_, index) => index + 1);
const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const PRISONS = [5, 12, 17];
const HALVE_TARGETS = [[20], [19], [null, 2], [18], [null, 3], [25]];
const KNOCKOUT_TARGETS = [[20, 1], [19, 1], [16, 1], [16, 2], [20, 2], [19, 3], [20, 3], [25, 2]];
export const MORPION_GRID = [[20, 2], [19, 2], [18, 2], [20, 3], [25], [18, 3], [20, 1], [19, 1], [18, 1]];
const ALIGNMENTS = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export const VARIANT_MODES = {
  baseball: { title: "Baseball", min: 2, summary: "Marquez des courses du 1 au 9.", rules: "Le numéro de la manche, de 1 à 9, est la seule cible. Chaque simple, double ou triple rapporte respectivement 1, 2 ou 3 courses. Le meilleur total après les neuf manches gagne." },
  killer: { title: "Killer", min: 3, summary: "Activez votre double et défendez vos trois vies.", rules: "Chaque joueur reçoit un numéro distinct et trois vies. Touchez votre double pour vous activer. Ensuite, un double adverse lui coûte une vie et votre propre double vous en coûte une. En équipe, les doubles de vos coéquipiers sont protégés. Le dernier joueur ou la dernière équipe en lice gagne." },
  scram: { title: "Scram", min: 2, max: 2, summary: "Bloquez les cibles ou marquez dessus, puis inversez les rôles.", rules: "Le bloqueur ferme les numéros 1 à 20 et le bull avec trois marques par cible. Le marqueur score uniquement sur les numéros ouverts. Une fois toutes les cibles fermées, les rôles s’inversent. Le meilleur score obtenu dans le rôle de marqueur gagne." },
  shanghai: { title: "Shanghai", min: 2, summary: "Touchez simple, double et triple du même numéro pour gagner.", rules: "Chaque manche vise un numéro, de 1 à 7 ou de 1 à 20. Seul le numéro du tour rapporte des points. Un simple, un double et un triple de ce numéro dans la même volée donnent la victoire immédiate. Sinon, le meilleur total gagne." },
  bobs27: { title: "Bob’s 27", min: 1, summary: "Enchaînez les doubles sans épuiser vos 27 points.", rules: "Partez à 27. À chaque manche, visez un double différent, du double 1 au double 20 puis au bull à 50. Chaque réussite ajoute sa valeur. Une volée sans réussite la retire une fois. À zéro, le défi s’arrête pour ce joueur ou cette équipe." },
  halve: { title: "Halve-It", min: 2, summary: "Réussissez chaque défi ou perdez la moitié du total.", rules: "Visez successivement le 20, le 19, un double numéroté, le 18, un triple et le bull. Les fléchettes dans la cible du tour marquent leur valeur. Une volée sans réussite divise le total par deux, arrondi à l’entier inférieur." },
  knockout: { title: "Knockout", min: 2, summary: "Une fléchette par tour pour conserver votre place.", rules: "Chaque joueur encore en lice a une fléchette pour toucher la zone annoncée. Une erreur élimine le joueur après la manche. Si tout le monde rate, les mêmes joueurs rejouent sur la cible suivante. La difficulté progresse des simples jusqu’au bull à 50." },
  morpion: { title: "Tic-Tac-Toe", min: 2, max: 2, summary: "Choisissez une case et alignez trois marques.", rules: "Choisissez une case libre au début de votre volée. Touchez la zone inscrite sur la case pour y placer votre symbole. Si vous ratez vos trois fléchettes, la case reste libre. Trois symboles alignés gagnent. Une grille pleine sans alignement donne une égalité." },
  shooter: { title: "Shooter", min: 2, summary: "Atteignez ou dépassez le total choisi avant vos adversaires.", rules: "Tous les lancers marquent leur valeur. Le premier joueur ou la première équipe à atteindre ou dépasser l’objectif sélectionné gagne." },
  superBull: { title: "Super Bull", min: 1, summary: "Marquez uniquement au centre de la cible.", rules: "Le bull extérieur rapporte 25 points et le bull intérieur 50. Le reste de la cible vaut zéro. Le meilleur score après le nombre de tours choisi gagne." },
  prisoner: { title: "Prisoner", min: 2, summary: "Évitez les prisons et libérez les premières fléchettes capturées.", rules: "Les numéros 5, 12 et 17 capturent une fléchette. Un numéro voisin hors prison libère la plus ancienne fléchette adverse de l’une de ses prisons voisines. Le tableau tient le compte des prisonniers. Le plus petit total après le nombre de tours choisi gagne." },
  "170": { title: "Le 170", min: 1, summary: "Terminez 170 en double, avec le moins de fléchettes possible.", rules: "Partez à 170 et visez une sortie en double. Une volée qui dépasse le reste, laisse 1 ou termine sur une autre zone est annulée. En compétition, tous peuvent terminer la manche en cours après la première sortie. Le moins de fléchettes lancées parmi les sorties valides l’emporte." },
};

export function variantConfigValid(config) {
  const { mode, names, teamSize, variant } = config;
  const definition = VARIANT_MODES[mode];
  if (!definition) return variant === undefined;
  const sides = teamSize ? 2 : names.length;
  const population = mode === "killer" || mode === "knockout" ? names.length : sides;
  if (population < definition.min || population > (definition.max ?? 6)) return false;
  if (mode === "killer") {
    const numbers = variant?.numbers;
    return Array.isArray(numbers) && numbers.length === names.length
      && new Set(numbers).size === numbers.length && numbers.every((number) => NUMBERS.includes(number));
  }
  if (mode === "shanghai") return [7, 20].includes(variant?.rounds);
  if (mode === "shooter") return [250, 500, 1000].includes(variant?.target);
  return variant === undefined;
}

export function variantOptions(mode, selection, random = Math.random) {
  if (mode === "shanghai") return { rounds: Number(selection) };
  if (mode === "shooter") return { target: Number(selection) };
  if (mode === "killer") {
    const numbers = [...NUMBERS];
    for (let i = numbers.length - 1; i > 0; i -= 1) {
      const index = Math.floor(random() * (i + 1));
      [numbers[i], numbers[index]] = [numbers[index], numbers[i]];
    }
    return { numbers: numbers.slice(0, Number(selection)) };
  }
  return undefined;
}

export function x01Bust(remaining, doubleOut, multiplier) {
  return remaining < 0 || (doubleOut && (remaining === 1 || (remaining === 0 && multiplier !== 2)));
}

function matches([segment, multiplier], [target, ring]) {
  return segment > 0 && (target == null || target === segment)
    && (ring === undefined || (ring === multiplier && (target != null || segment !== 25)));
}

function activeSides(ctx) {
  return [...new Set(ctx.state.players.flatMap((player, index) => player.alive ? [ctx.sideOf(index)] : []))];
}

function add(turn, points) {
  turn.side.value += points;
  turn.change += points;
}

function finish(ctx, winners) {
  ctx.state.completed = true;
  ctx.winners = winners;
}

function endByValue(ctx, indices, preference = "max") {
  if (!indices.length) {
    finish(ctx, []);
    return;
  }
  const values = indices.map((index) => ctx.sides[index].value);
  const score = Math[preference](...values);
  finish(ctx, indices.filter((index) => ctx.sides[index].value === score));
}

function selectTarget(ctx) {
  const { config, state } = ctx;
  const round = state.round;
  switch (config.mode) {
    case "baseball": return [round];
    case "shanghai": return [round];
    case "bobs27": return [round === 21 ? 25 : round, 2];
    case "halve": return HALVE_TARGETS[round - 1];
    case "knockout": return KNOCKOUT_TARGETS[Math.min(round, KNOCKOUT_TARGETS.length) - 1];
    case "superBull": return [25];
    case "morpion": return MORPION_GRID[state.extra.cell];
    default: return undefined;
  }
}

function killerDart(ctx, turn, [segment, multiplier]) {
  if (multiplier !== 2) return;
  const index = ctx.config.variant.numbers.indexOf(segment);
  if (index < 0) return;
  const victim = ctx.state.players[index];
  if (!victim.alive) return;
  if (!turn.player.killer) {
    if (index === turn.index) {
      turn.player.killer = true;
      turn.note = "Killer activé";
    }
    return;
  }
  if (index !== turn.index && ctx.sideOf(index) === turn.sideIndex) return;
  victim.value -= 1;
  if (victim.value === 0) victim.alive = false;
  const remaining = activeSides(ctx);
  if (remaining.length <= 1) finish(ctx, remaining);
  if (!turn.player.alive) turn.end = true;
  if (index !== turn.index) turn.change += 1;
  turn.note = victim.alive ? victim.name + " perd une vie" : victim.name + " est éliminé";
}

function scramDart(ctx, turn, [segment, multiplier]) {
  if (!segment) return;
  const { extra } = ctx.state;
  const index = segment === 25 ? 20 : segment - 1;
  if (turn.sideIndex === extra.stopper) {
    const marks = Math.min(3 - extra.scramMarks[index], multiplier);
    extra.scramMarks[index] += marks;
    turn.marks += marks;
    if (extra.scramMarks.every((value) => value === 3)) {
      turn.end = true;
      turn.swap = true;
      if (extra.phase === 2) endByValue(ctx, [0, 1]);
    }
  } else if (extra.scramMarks[index] < 3) {
    add(turn, segment * multiplier);
  }
}

function prisonerDart(ctx, turn, segment) {
  const prisoners = ctx.state.extra.prisoners;
  if (PRISONS.includes(segment)) {
    prisoners.push({ side: turn.sideIndex, segment });
    add(turn, 1);
    return;
  }
  if (!segment || segment === 25) return;
  const position = SEGMENTS.indexOf(segment);
  const neighbors = [SEGMENTS[(position + 19) % 20], SEGMENTS[(position + 1) % 20]];
  const index = prisoners.findIndex((prisoner) => prisoner.side !== turn.sideIndex && neighbors.includes(prisoner.segment));
  if (index === -1) return;
  const [released] = prisoners.splice(index, 1);
  ctx.sides[released.side].value -= 1;
  turn.marks += 1;
}

const RULES = {
  baseball: { rounds: 9, hit: (_, turn, [, multiplier]) => add(turn, multiplier) },
  shanghai: {
    rounds: (config) => config.variant.rounds,
    hit(ctx, turn, [segment, multiplier]) {
      add(turn, segment * multiplier);
      turn.rings.add(multiplier);
      if (turn.rings.size === 3) {
        turn.note = "Shanghai";
        finish(ctx, [turn.sideIndex]);
      }
    },
  },
  bobs27: {
    rounds: 21,
    start: 27,
    hit: (_, turn, [segment]) => add(turn, segment * 2),
    close(ctx, turn) {
      if (!turn.change) {
        const [target] = selectTarget(ctx);
        add(turn, -Math.min(turn.side.value, target * 2));
      }
      if (turn.side.value === 0) {
        turn.side.alive = false;
        turn.note = "Éliminé";
        if (ctx.sides.every((side) => !side.alive)) finish(ctx, []);
      }
    },
  },
  halve: {
    rounds: HALVE_TARGETS.length,
    hit: (_, turn, [segment, multiplier]) => add(turn, segment * multiplier),
    close(_, turn) {
      if (!turn.change) {
        add(turn, Math.floor(turn.side.value / 2) - turn.side.value);
        turn.note = "Score divisé par deux";
      }
    },
  },
  superBull: {
    rounds: (config) => config.rounds,
    hit: (_, turn, [segment, multiplier]) => add(turn, segment * multiplier),
  },
  shooter: {
    dart(ctx, turn, [segment, multiplier]) {
      add(turn, segment * multiplier);
      if (turn.side.value >= ctx.config.variant.target) finish(ctx, [turn.sideIndex]);
    },
  },
  killer: { dart: killerDart },
  scram: { dart: scramDart },
  knockout: {
    darts: 1,
    hit: (_, turn) => { turn.marks = 1; },
    close(ctx, turn) {
      if (!turn.marks) ctx.state.extra.misses.add(turn.index);
      turn.note = turn.marks ? "Cible touchée" : "Cible manquée";
    },
    round(ctx) {
      const { players, extra } = ctx.state;
      const playing = players.filter((player) => player.alive).length;
      if (extra.misses.size < playing) {
        for (const index of extra.misses) players[index].alive = false;
      } else {
        extra.retry = true;
      }
      extra.misses.clear();
      const remaining = activeSides(ctx);
      if (remaining.length === 1) finish(ctx, remaining);
    },
  },
  morpion: {
    hit(ctx, turn) {
      const { extra } = ctx.state;
      extra.grid[extra.cell] = turn.sideIndex;
      add(turn, 1);
      turn.end = true;
      turn.note = "Case gagnée";
      if (ALIGNMENTS.some((line) => line.every((index) => extra.grid[index] === turn.sideIndex))) {
        finish(ctx, [turn.sideIndex]);
      } else if (extra.grid.every((cell) => cell !== null)) {
        finish(ctx, [0, 1]);
      }
    },
  },
  prisoner: {
    rounds: (config) => config.rounds,
    least: true,
    dart: (ctx, turn, [segment]) => prisonerDart(ctx, turn, segment),
  },
  "170": {
    start: 170,
    dart(ctx, turn, [segment, multiplier]) {
      const remaining = turn.side.value - segment * multiplier;
      if (x01Bust(remaining, true, multiplier)) {
        turn.side.value = turn.initialValue;
        turn.change = 0;
        turn.bust = true;
        turn.end = true;
      } else {
        turn.side.value = remaining;
        turn.change += segment * multiplier;
      }
      if (remaining !== 0 || turn.bust) return;
      turn.side.finished = true;
      turn.end = true;
      turn.note = "Sortie réussie";
      if (ctx.sides.length === 1) finish(ctx, [0]);
    },
    round(ctx) {
      const completed = ctx.sides.filter((side) => side.finished);
      if (!completed.length) return;
      const best = Math.min(...completed.map((side) => side.matchDarts));
      finish(ctx, ctx.sides.flatMap((side, index) => side.finished && side.matchDarts === best ? [index] : []));
    },
  },
};

function makeTurn(ctx) {
  const { current, players } = ctx.state;
  const sideIndex = ctx.sideOf(current);
  const side = ctx.sides[sideIndex];
  return {
    index: current, player: players[current], sideIndex, side, initialValue: side.value,
    change: 0, marks: 0, rings: new Set(), note: "", end: false, bust: false, swap: false,
  };
}

function advance(ctx, turn, rule, maxRounds) {
  const { state, sides } = ctx;
  if (turn.swap) {
    state.extra.stopper = 1;
    state.extra.phase = 2;
    state.extra.scramMarks.fill(0);
  }
  if (ctx.config.mode === "morpion") state.extra.cell = null;
  do {
    state.current = (state.current + 1) % state.players.length;
    if (state.current === 0) {
      rule.round?.(ctx);
      if (!state.completed && maxRounds && state.round >= maxRounds) {
        const contenders = sides.flatMap((side, index) => side.alive ? [index] : []);
        endByValue(ctx, contenders, rule.least ? "min" : "max");
      }
      if (state.completed) return;
      state.round += 1;
    }
  } while (!state.players[state.current].alive || !sides[ctx.sideOf(state.current)].alive
    || sides[ctx.sideOf(state.current)].finished);
}

export function evaluateVariant({ config, actions }, teamIndex) {
  const rule = RULES[config.mode];
  const sideOf = config.teamSize ? teamIndex : (index) => index;
  const side = (name) => ({ name, value: rule.start ?? 0, alive: true, matchDarts: 0, finished: false });
  const teams = config.teamSize ? config.teamNames.map(side) : null;
  const players = config.names.map((name) => ({
    ...side(name), darts: 0, turns: 0, points: 0, best: 0, killer: false,
  }));
  if (config.mode === "killer") for (const player of players) player.value = 3;
  const extra = { phase: 1, stopper: 0, scramMarks: Array(21).fill(0), grid: Array(9).fill(null), cell: null, prisoners: [], misses: new Set(), retry: false };
  const maxRounds = typeof rule.rounds === "function" ? rule.rounds(config) : rule.rounds;
  const state = {
    family: "variant", current: 0, round: 1, maxRounds, maxDarts: rule.darts ?? 3, darts: [],
    completed: false, players, teams, journal: [], winners: [], extra,
  };
  const ctx = { config, state, sideOf, sides: teams ?? players, winners: [] };
  let turn = makeTurn(ctx);
  let aims = [];
  for (const action of actions) {
    if (state.completed) break;
    const dart = action?.dart ?? action;
    if (dart && !Array.isArray(dart)) {
      if (config.mode === "morpion" && !state.darts.length && extra.grid[action.cell] === null) extra.cell = action.cell;
      continue;
    }
    if (dart !== null) {
      if (config.mode === "morpion" && extra.cell === null) continue;
      if (action.dart) aims[state.darts.length] = action.aim;
      state.darts.push(dart);
      turn.player.darts += 1;
      turn.side.matchDarts += 1;
      extra.retry = false;
      if (rule.dart) rule.dart(ctx, turn, dart);
      else if (matches(dart, selectTarget(ctx))) rule.hit(ctx, turn, dart);
    }
    if (action !== null && !turn.end && !state.completed && state.darts.length < state.maxDarts) continue;
    rule.close?.(ctx, turn);
    turn.player.turns += 1;
    const earned = ["knockout", "prisoner"].includes(config.mode) ? turn.marks : Math.max(0, turn.change);
    turn.player.points += earned;
    turn.player.best = Math.max(turn.player.best, earned);
    state.journal.push({
      playerIndex: turn.index, round: state.round, darts: state.darts, change: turn.change,
      marks: turn.marks, bust: turn.bust, note: turn.note,
      ...(aims.length > 0 && { aims }),
    });
    state.darts = [];
    aims = [];
    if (state.completed) break;
    advance(ctx, turn, rule, maxRounds);
    if (!state.completed) turn = makeTurn(ctx);
  }
  state.target = state.completed ? undefined : selectTarget(ctx);
  if (config.mode === "knockout") for (const player of players) player.value = Number(player.alive);
  if (teams && ["killer", "knockout"].includes(config.mode)) {
    for (const [index, player] of players.entries()) teams[sideOf(index)].value += player.value;
  }
  state.winners = teams ? players.flatMap((_, index) => ctx.winners.includes(sideOf(index)) ? [index] : []) : ctx.winners;
  return state;
}
