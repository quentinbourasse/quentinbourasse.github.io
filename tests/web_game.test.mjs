import assert from "node:assert/strict";
import test from "node:test";
import { dartAtPoint } from "../src/web/static/board.js";
import { checkout, createGame, evaluateGame, validConfig, validDart } from "../src/web/static/game.js";
import { decodeBackup, decodeProfile, emptyProfile, encodeBackup, mergeHistory, saveGame } from "../src/web/static/storage.js";

function game(mode, actions, overrides = {}) {
  const config = {
    mode, names: ["Camille", "Morgan"], doubleOut: true, cricketPoints: true, rounds: 5, ...overrides,
  };
  return { ...createGame(config, "example", 1), actions };
}

test("301 double-out cancels the whole visit and undo restores the original player and score", () => {
  const prefix = [[20, 3], [20, 3], [20, 3], null, [20, 3], [7, 3], null, null];
  const beforeBust = game("301", [...prefix, [20, 1]]);
  const bust = evaluateGame({ ...beforeBust, actions: [...beforeBust.actions, [20, 1]] });
  assert.deepEqual(bust.players.map(({ value }) => value), [40, 301]);
  assert.equal(bust.current, 1);
  assert.equal(bust.journal.at(-1).bust, true);
  assert.equal(bust.journal.at(-1).change, 0);
  const restored = evaluateGame(beforeBust);
  assert.equal(restored.current, 0);
  assert.equal(restored.players[0].value, 20);
  assert.deepEqual(restored.darts, [[20, 1]]);
});

test("double bull completes 501 in double-out and a single may finish straight-out", () => {
  const prefix = [...Array(7).fill([20, 3]), [10, 3], [1, 1]];
  const solo = { names: ["Camille"] };
  const doubleBull = evaluateGame(game("501", [...prefix, [25, 2]], solo));
  assert.deepEqual(doubleBull.winners, [0]);
  assert.equal(doubleBull.players[0].value, 0);
  const attempt = game("501", [...prefix, [10, 3], [20, 1]], solo);
  assert.equal(evaluateGame(attempt).journal.at(-1).bust, true);
  attempt.config.doubleOut = false;
  assert.deepEqual(evaluateGame(attempt).winners, [0]);
});

test("Cricket scores surplus marks against players still open and requires a sufficient lead", () => {
  const first = [[20, 2], [20, 3], null, [20, 3], [19, 3], [19, 3]];
  const scored = evaluateGame(game("cricket", first));
  assert.deepEqual(scored.players.map(({ value }) => value), [40, 57]);
  const closeRest = [
    [19, 3], [18, 3], [17, 3], null, [16, 3], [15, 3], [25, 2], null, [25, 1],
  ];
  const closed = evaluateGame(game("cricket", [...first, ...closeRest]));
  assert.deepEqual(closed.players[0].marks, [3, 3, 3, 3, 3, 3, 3]);
  assert.deepEqual(closed.winners, []);
  const wins = evaluateGame(game("cricket", [...first, ...closeRest, [25, 1]]));
  assert.deepEqual(wins.winners, [0]);
  const noPoints = evaluateGame(game("cricket", [...first, ...closeRest], { cricketPoints: false }));
  assert.deepEqual(noPoints.winners, [0]);
  assert.deepEqual(noPoints.players.map(({ value }) => value), [0, 0]);
});

test("Tour de l’horloge validates only the current target and ends at the bull", () => {
  const actions = [[2, 3], ...Array.from({ length: 20 }, (_, index) => [index + 1, 2]), [25, 1]];
  const result = evaluateGame(game("clock", actions, { names: ["Camille"] }));
  assert.deepEqual(result.winners, [0]);
  assert.equal(result.players[0].value, 22);
  assert.equal(result.players[0].darts, 22);
});

test("Score libre waits for all players and archives ties once, even after reloading", () => {
  const rounds = [[20, 3], null, [20, 3], null, ...Array(7).fill(null)];
  const incomplete = game("free", rounds);
  assert.deepEqual(evaluateGame(incomplete).winners, []);
  const complete = game("free", [...rounds, null]);
  const result = evaluateGame(complete);
  assert.deepEqual(result.winners, [0, 1]);
  assert.deepEqual(result.players.map(({ value, best }) => [value, best]), [[60, 60], [60, 60]]);
  const stored = saveGame(emptyProfile(), complete, result, 2);
  const { profile, damaged } = decodeProfile(JSON.stringify(stored));
  assert.equal(damaged, false);
  assert.deepEqual(profile, stored);
  assert.equal(saveGame(profile, complete, result, 3).history.length, 1);
  assert.deepEqual(saveGame(profile, incomplete, evaluateGame(incomplete), 4).history, []);
});

test("invalid local data does not prevent a new game", () => {
  const raw = JSON.stringify({ game: { config: {} }, history: [null], entry: "unknown" });
  assert.deepEqual(decodeProfile(raw), { profile: emptyProfile(), damaged: true });
  assert.equal(decodeProfile("{").damaged, true);
  assert.equal(validDart([25, 3]), false);
  assert.equal(validDart([21, 1]), false);
});

test("checkout stays within the available darts and requires a double when configured", () => {
  assert.deepEqual(checkout(170, 3, true), [[20, 3], [20, 3], [25, 2]]);
  assert.deepEqual(checkout(169, 3, true), []);
  assert.deepEqual(checkout(50, 1, true), [[25, 2]]);
  assert.deepEqual(checkout(1, 1, true), []);
  assert.deepEqual(checkout(1, 1, false), [[1, 1]]);
  for (let score = 2; score <= 180; score += 1) {
    for (const limit of [1, 2, 3]) {
      const route = checkout(score, limit, true);
      if (route.length === 0) continue;
      assert.ok(route.length <= limit);
      assert.ok(route.every(validDart));
      assert.equal(route.at(-1)[1], 2);
      assert.equal(route.reduce((sum, [n, m]) => sum + n * m, 0), score);
    }
  }
});

test("the interactive target maps regulation sectors, rings and misses", () => {
  assert.deepEqual(dartAtPoint(260, 260), [25, 2]);
  assert.deepEqual(dartAtPoint(260, 245), [25, 1]);
  assert.deepEqual(dartAtPoint(260, 190), [20, 1]);
  assert.deepEqual(dartAtPoint(260, 130), [20, 3]);
  assert.deepEqual(dartAtPoint(260, 52), [20, 2]);
  assert.deepEqual(dartAtPoint(390, 260), [6, 3]);
  assert.deepEqual(dartAtPoint(260, 0), [0, 1]);
});

test("an X01 handicap sets each starting score and is preserved in the final stats", () => {
  const config = { startingScores: [82, 66] };
  const bust = evaluateGame(game("301", [[20, 3], [8, 3]], config));
  assert.deepEqual(bust.players.map(({ value }) => value), [82, 66]);
  assert.equal(bust.journal[0].bust, true);

  const match = game("301", [[20, 3], [8, 3], [20, 3], [3, 2]], config);
  const finished = evaluateGame(match);
  assert.deepEqual(finished.winners, [1]);
  const stored = saveGame(emptyProfile(), match, finished, 5);
  assert.deepEqual(stored.history[0].config.startingScores, [82, 66]);
  assert.deepEqual(stored.history[0].players, [
    { value: 82, darts: 2, points: 0, best: 0, turns: 1 },
    { value: 0, darts: 2, points: 66, best: 66, turns: 1 },
  ]);
  assert.equal(validConfig({ ...match.config, startingScores: [1, 66] }), false);
  assert.equal(validConfig({ ...match.config, startingScores: [82] }), false);
});

test("Cut-Throat awards surplus points to every opponent still open on the target", () => {
  const config = { names: ["Camille", "Morgan", "Sacha"], cricketScoring: "cutthroat" };
  const throws = [[20, 2], [20, 3], null, [20, 3], [20, 1], null];
  const result = evaluateGame(game("cricket", throws, config));
  assert.deepEqual(result.players.map(({ value }) => value), [0, 40, 60]);
  assert.deepEqual(result.journal.map(({ change, marks }) => ({ change, marks })), [
    { change: 80, marks: 3 }, { change: 20, marks: 3 },
  ]);
  assert.equal(validConfig(game("cricket", [], { ...config, names: ["Sacha"] }).config), false);
});

test("a closed Cut-Throat player can win during another player's visit", () => {
  const config = { names: ["Camille", "Morgan", "Sacha"], cricketScoring: "cutthroat" };
  const turns = [
    null, [20, 3], [20, 3], null, [20, 3], [19, 3], [19, 3],
    [19, 3], null, null, [19, 3], [19, 3], null,
    [20, 3], [18, 3], [17, 3], null, null,
    [16, 3], [15, 3], [25, 2], null, null,
    [25, 1], null, [18, 3],
  ];
  const before = evaluateGame(game("cricket", turns, config));
  assert.deepEqual(before.players.map(({ value }) => value), [117, 171, 60]);
  assert.deepEqual(before.players[0].marks, [3, 3, 3, 3, 3, 3, 3]);
  assert.deepEqual(before.winners, []);
  const result = evaluateGame(game("cricket", [...turns, [18, 3]], config));
  assert.deepEqual(result.players.map(({ value }) => value), [117, 171, 114]);
  assert.deepEqual(result.winners, []);
  const won = evaluateGame(game("cricket", [...turns, [18, 3], [18, 1]], config));
  assert.deepEqual(won.players.map(({ value }) => value), [117, 171, 132]);
  assert.deepEqual(won.winners, [0]);
  assert.equal(won.journal.at(-1).playerIndex, 1);
});

test("Clock supports the requested rings and uses double bull for Double Clock", () => {
  const actions = [[1, 1], [1, 3], ...Array.from({ length: 20 }, (_, index) => [index + 1, 2]), [25, 1]];
  const config = { names: ["Camille"], clockRing: "double" };
  const beforeBull = evaluateGame(game("clock", actions, config));
  assert.equal(beforeBull.players[0].value, 21);
  assert.deepEqual(beforeBull.winners, []);
  const won = evaluateGame(game("clock", [...actions, [25, 2]], config));
  assert.deepEqual(won.winners, [0]);
  assert.equal(won.players[0].darts, 24);
  assert.equal(won.players[0].best, 3);

  const triples = Array.from({ length: 20 }, (_, index) => [index + 1, 3]);
  assert.deepEqual(evaluateGame(game("clock", [...triples, [25, 1]], { ...config, clockRing: "triple" })).winners, [0]);
});

test("the archive and backup retain more than 80 results and import them without duplicates", () => {
  let stored = emptyProfile();
  for (let index = 0; index < 110; index += 1) {
    const completed = { ...game("free", [[20, 3], null, null], { rounds: 1 }), id: "game-" + index };
    const result = evaluateGame(completed);
    assert.deepEqual(result.winners, [0]);
    stored = saveGame(stored, completed, result, index + 2);
  }
  const { profile, damaged } = decodeProfile(JSON.stringify(stored));
  assert.equal(damaged, false);
  assert.equal(profile.history.length, 110);
  const backup = decodeBackup(encodeBackup(profile.history));
  assert.deepEqual(backup, profile.history);
  assert.equal(mergeHistory(backup.slice(0, 2), backup, "game-0").length, 109);
  assert.equal(mergeHistory(backup.slice(0, 2), backup).at(0).id, "game-109");
  assert.throws(() => decodeBackup(JSON.stringify({ format: "darts-master-history", version: 1, history: [null] })));
});
