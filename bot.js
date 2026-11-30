import { checkout, cricketScoring, CRICKET_TARGETS } from "./game.js";

const BOARD = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const SCORING = {
  beginner: { hit: 0.10, near: 0.48, miss: 0.16 },
  club: { hit: 0.30, near: 0.53, miss: 0.07 },
  expert: { hit: 0.55, near: 0.37, miss: 0.02 },
};
const FINISHING = {
  beginner: { hit: 0.12, near: 0.42, miss: 0.20 },
  club: { hit: 0.33, near: 0.42, miss: 0.12 },
  expert: { hit: 0.56, near: 0.33, miss: 0.04 },
};

function x01Aim(player, dartsLeft, doubleOut) {
  const points = player.value;
  const route = checkout(points, dartsLeft, doubleOut);
  if (route.length) return route[0];
  const setup = checkout(points, 3, doubleOut);
  if (setup.length) return setup[0];
  for (const multiplier of [3, 2, 1]) {
    for (const segment of BOARD) {
      if (points - segment * multiplier >= (doubleOut ? 2 : 1)) return [segment, multiplier];
    }
  }
  return [1, 1];
}

function cricketAim(bot, opponent, config) {
  const targetIndex = bot.marks.findIndex((marks) => marks < 3);
  const points = cricketScoring(config);
  const behind = points === "cutthroat" ? bot.value > opponent.value : bot.value < opponent.value;
  const openToScore = bot.marks.findIndex((marks, index) => marks === 3 && opponent.marks[index] < 3);
  if (points !== "none" && behind && openToScore !== -1) {
    const target = CRICKET_TARGETS[openToScore];
    return [target, target === 25 ? 2 : 3];
  }
  const target = CRICKET_TARGETS[Math.max(0, targetIndex)];
  const marksNeeded = 3 - bot.marks[Math.max(0, targetIndex)];
  if (target === 25) return [25, marksNeeded === 1 ? 1 : 2];
  if (points === "none" || opponent.marks[targetIndex] === 3) return [target, Math.max(1, marksNeeded)];
  return [target, 3];
}

export function botDart(config, state, random = Math.random) {
  const player = state.players[1];
  const aim = config.mode === "cricket"
    ? cricketAim(player, state.players[0], config)
    : x01Aim(player, 3 - state.darts.length, config.doubleOut);
  const [segment, multiplier] = aim;
  const accuracy = multiplier === 2 || segment === 25 ? FINISHING[config.bot.precision] : SCORING[config.bot.scoring];
  const roll = random();
  const hit = multiplier === 1 && segment !== 25 ? accuracy.hit + accuracy.near : accuracy.hit;
  if (roll < hit) return aim;
  if (roll >= 1 - accuracy.miss) return [0, 1];
  if (roll < accuracy.hit + accuracy.near) return [segment, 1];
  const index = BOARD.indexOf(segment);
  if (index === -1) return [BOARD[Math.floor(random() * BOARD.length)], 1];
  const side = random() < 0.5 ? 1 : -1;
  return [BOARD[(index + side + BOARD.length) % BOARD.length], 1];
}
