/*
 * Headless tests for the pure game logic in js/logic.js.
 *
 * Run with:  node tests/run-tests.js
 * No test framework is required; this file exits with status 1 on failure.
 */
'use strict';

const assert = require('assert');
const logic = require('../js/logic.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('ok   - ' + name);
  } catch (err) {
    failed += 1;
    console.error('FAIL - ' + name);
    console.error('       ' + (err && err.message ? err.message : err));
  }
}

// Helper: place the ball just below a brick, aimed straight at it.
function aimAtBrick(state, brick) {
  state.phase = 'playing';
  state.ball.x = brick.x + brick.width / 2;
  state.ball.y = brick.y + brick.height + state.ball.radius + 1;
  state.ball.vx = 0;
  state.ball.vy = -300;
}

// --- Level generation -------------------------------------------------------

test('level 1 starts with a full grid of one-hit bricks', () => {
  const state = logic.createInitialState();
  assert.strictEqual(state.bricks.length, logic.rowsForLevel(1) * logic.BRICK_COLS);
  assert.ok(state.bricks.every((brick) => brick.hits === 1 && brick.maxHits === 1));
});

test('higher levels add rows and toughness up to a cap', () => {
  assert.strictEqual(logic.rowsForLevel(1), 4);
  assert.strictEqual(logic.rowsForLevel(3), 5);
  assert.strictEqual(logic.rowsForLevel(15), 8);
  assert.strictEqual(logic.maxHitsForLevel(1), 1);
  assert.strictEqual(logic.maxHitsForLevel(3), 2);
  assert.strictEqual(logic.maxHitsForLevel(5), 3);
  assert.strictEqual(logic.maxHitsForLevel(50), 3);

  const bricks = logic.generateBricks(5);
  assert.strictEqual(bricks.length, logic.rowsForLevel(5) * logic.BRICK_COLS);
  assert.strictEqual(bricks[0].hits, 3); // top row is toughest
  assert.strictEqual(bricks[3 * logic.BRICK_COLS].hits, 2); // fourth row is weaker
});

test('ball speed grows with the level and is capped', () => {
  assert.strictEqual(logic.ballSpeedForLevel(1), logic.BALL_BASE_SPEED);
  assert.ok(logic.ballSpeedForLevel(2) > logic.ballSpeedForLevel(1));
  assert.strictEqual(logic.ballSpeedForLevel(1000), logic.BALL_MAX_SPEED);
});

test('points scale with brick toughness and level', () => {
  assert.strictEqual(logic.pointsForBrick(1, 1), 10);
  assert.strictEqual(logic.pointsForBrick(2, 1), 20);
  assert.strictEqual(logic.pointsForBrick(1, 3), 15);
  assert.strictEqual(logic.pointsForBrick(3, 5), 60);
});

// --- State and input ----------------------------------------------------------

test('initial state waits on the paddle with full lives', () => {
  const state = logic.createInitialState();
  assert.strictEqual(state.phase, 'ready');
  assert.strictEqual(state.level, 1);
  assert.strictEqual(state.lives, logic.START_LIVES);
  assert.strictEqual(state.score, 0);
  assert.strictEqual(state.ball.y, state.paddle.y - state.ball.radius - 1);
  assert.strictEqual(state.ball.vx, 0);
  assert.strictEqual(state.ball.vy, 0);
});

test('the paddle stays inside the canvas', () => {
  const state = logic.createInitialState();
  logic.movePaddleTo(state, -100);
  assert.strictEqual(state.paddle.x, 0);
  logic.movePaddleTo(state, logic.CANVAS_WIDTH + 100);
  assert.strictEqual(state.paddle.x, logic.CANVAS_WIDTH - state.paddle.width);
});

test('the ball follows the paddle while waiting to launch', () => {
  const state = logic.createInitialState();
  logic.movePaddleTo(state, 200);
  logic.step(state, 1 / 60);
  assert.strictEqual(state.ball.x, state.paddle.x + state.paddle.width / 2);
});

test('launchBall starts play with an upward velocity', () => {
  const state = logic.createInitialState();
  const straightUp = () => 0.5; // middle of the random range
  assert.strictEqual(logic.launchBall(state, straightUp), true);
  assert.strictEqual(state.phase, 'playing');
  assert.strictEqual(state.ball.vx, 0);
  assert.strictEqual(state.ball.vy, -logic.ballSpeedForLevel(1));
  assert.strictEqual(logic.launchBall(state, straightUp), false); // no double launch
});

// --- Physics ---------------------------------------------------------------------

test('the ball bounces off the side walls', () => {
  const state = logic.createInitialState();
  state.phase = 'playing';
  state.ball.x = 4;
  state.ball.y = 300;
  state.ball.vx = -100;
  state.ball.vy = 0;
  logic.step(state, 0.1);
  assert.strictEqual(state.ball.x, state.ball.radius);
  assert.strictEqual(state.ball.vx, 100);
});

test('the ball bounces off the top wall', () => {
  const state = logic.createInitialState();
  state.phase = 'playing';
  state.ball.x = 400;
  state.ball.y = 4;
  state.ball.vx = 0;
  state.ball.vy = -100;
  logic.step(state, 0.1);
  assert.strictEqual(state.ball.y, state.ball.radius);
  assert.strictEqual(state.ball.vy, 100);
});

test('the ball bounces off the paddle and the combo resets', () => {
  const state = logic.createInitialState();
  state.phase = 'playing';
  state.combo = 3;
  state.ball.x = state.paddle.x + state.paddle.width / 2;
  state.ball.y = state.paddle.y - 2;
  state.ball.vx = 0;
  state.ball.vy = 200;
  const events = logic.step(state, 1 / 60);
  assert.ok(state.ball.vy < 0);
  assert.strictEqual(state.combo, 0);
  assert.ok(events.some((event) => event.type === 'paddle-hit'));
});

test('paddle edge hits deflect the ball and keep its speed', () => {
  const state = logic.createInitialState();
  state.phase = 'playing';
  state.ball.x = state.paddle.x + 5; // near the left edge
  state.ball.y = state.paddle.y - 2;
  state.ball.vx = 0;
  state.ball.vy = 200;
  logic.step(state, 1 / 60);
  assert.ok(state.ball.vx < 0); // deflected to the left
  const speed = Math.hypot(state.ball.vx, state.ball.vy);
  assert.ok(Math.abs(speed - logic.ballSpeedForLevel(1)) < 0.0001);
});

test('circle/rect collision detects hits and misses', () => {
  const rect = { x: 100, y: 100, width: 50, height: 20 };
  const hit = { x: 125, y: 95, radius: 8 };
  const miss = { x: 125, y: 130, radius: 8 };
  assert.strictEqual(logic.circleIntersectsRect(hit, rect), true);
  assert.strictEqual(logic.circleIntersectsRect(miss, rect), false);
});

// --- Bricks, scoring, progression ---------------------------------------------------

test('destroying bricks awards points and grows the combo', () => {
  const state = logic.createInitialState();
  const first = state.bricks[0];
  aimAtBrick(state, first);
  const events = logic.step(state, 1 / 60);
  assert.strictEqual(state.bricks.length, logic.rowsForLevel(1) * logic.BRICK_COLS - 1);
  assert.strictEqual(state.combo, 1);
  assert.strictEqual(state.score, logic.pointsForBrick(1, 1));
  assert.ok(events.some((event) => event.type === 'brick-destroyed' && event.points === 10));

  const second = state.bricks[0];
  aimAtBrick(state, second);
  logic.step(state, 1 / 60);
  assert.strictEqual(state.combo, 2);
  // 1x for the first brick plus 2x for the second.
  assert.strictEqual(state.score, logic.pointsForBrick(1, 1) * 3);
});

test('the combo multiplier is capped', () => {
  const state = logic.createInitialState();
  state.bricks = state.bricks.slice(0, 7);
  for (let i = 0; i < 6; i++) {
    aimAtBrick(state, state.bricks[0]);
    logic.step(state, 1 / 60);
  }
  assert.strictEqual(state.combo, 6);
  // Multipliers per brick: 1 + 2 + 3 + 4 + 5 + 5 (capped).
  assert.strictEqual(state.score, logic.pointsForBrick(1, 1) * 20);
  assert.strictEqual(state.bricks.length, 1); // no level advance mid-test
});

test('tough bricks take multiple hits and score more', () => {
  const state = logic.createInitialState();
  state.level = 5;
  state.bricks = logic.generateBricks(5);
  const total = state.bricks.length;
  const brick = state.bricks[0];
  assert.strictEqual(brick.hits, 3);

  aimAtBrick(state, brick);
  let events = logic.step(state, 1 / 60);
  assert.strictEqual(brick.hits, 2);
  assert.strictEqual(state.bricks.length, total);
  assert.strictEqual(state.score, 0);
  assert.ok(events.some((event) => event.type === 'brick-damaged'));

  aimAtBrick(state, brick);
  logic.step(state, 1 / 60);
  assert.strictEqual(brick.hits, 1);

  aimAtBrick(state, brick);
  events = logic.step(state, 1 / 60);
  assert.strictEqual(state.bricks.length, total - 1);
  assert.strictEqual(state.score, logic.pointsForBrick(3, 5));
  assert.ok(events.some((event) => event.type === 'brick-destroyed'));
});

test('clearing the last brick advances the level', () => {
  const state = logic.createInitialState();
  state.bricks = state.bricks.slice(0, 1);
  aimAtBrick(state, state.bricks[0]);
  const events = logic.step(state, 1 / 60);
  assert.strictEqual(state.level, 2);
  assert.strictEqual(state.bricks.length, logic.rowsForLevel(2) * logic.BRICK_COLS);
  assert.strictEqual(state.phase, 'ready');
  assert.ok(events.some((event) => event.type === 'level-complete' && event.nextLevel === 2));
});

// --- Lives and game over ----------------------------------------------------------

test('losing the ball costs a life, then eventually the game', () => {
  const state = logic.createInitialState();

  function dropBall() {
    logic.launchBall(state, () => 0.5);
    state.ball.y = logic.CANVAS_HEIGHT + 10;
    state.ball.vy = 100;
    return logic.step(state, 1 / 60);
  }

  const events = dropBall();
  assert.strictEqual(state.lives, logic.START_LIVES - 1);
  assert.strictEqual(state.phase, 'ready');
  assert.ok(events.some((event) => event.type === 'life-lost'));

  dropBall();
  assert.strictEqual(state.lives, logic.START_LIVES - 2);

  dropBall();
  assert.strictEqual(state.lives, 0);
  assert.strictEqual(state.phase, 'game-over');
  assert.ok(events.some((event) => event.type === 'game-over'));
});

test('life-lost and game-over events report where the ball fell', () => {
  const state = logic.createInitialState();

  function dropAt(x) {
    logic.launchBall(state, () => 0.5);
    state.ball.x = x;
    state.ball.y = logic.CANVAS_HEIGHT + 10;
    state.ball.vy = 100;
    return logic.step(state, 1 / 60);
  }

  let events = dropAt(321);
  let event = events.find((e) => e.type === 'life-lost');
  assert.ok(event);
  assert.strictEqual(event.x, 321);
  assert.strictEqual(event.lives, logic.START_LIVES - 1);

  dropAt(150);
  events = dropAt(456);
  event = events.find((e) => e.type === 'game-over');
  assert.ok(event);
  assert.strictEqual(event.x, 456);
  assert.strictEqual(event.score, state.score);
});

test('stepping after game over changes nothing', () => {
  const state = logic.createInitialState();
  state.phase = 'game-over';
  state.ball.x = -100;
  state.ball.y = -100;
  logic.step(state, 1 / 60);
  assert.strictEqual(state.ball.x, -100);
  assert.strictEqual(state.ball.y, -100);
});

// --- Summary -------------------------------------------------------------------------

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
  process.exitCode = 1;
}
