/*
 * Neon Breakout: pure game logic.
 *
 * This module contains all game rules (state, physics, collisions, scoring,
 * level generation). It has no dependency on the DOM or any browser API so
 * it can be unit tested headlessly (see tests/run-tests.js).
 *
 * In the browser it is loaded as a plain script and exposes
 * window.NeonBreakout; in Node it is exported as a CommonJS module.
 */
(function (exports) {
  'use strict';

  // --- Constants -----------------------------------------------------------

  const CANVAS_WIDTH = 800;
  const CANVAS_HEIGHT = 600;

  const PADDLE_WIDTH = 110;
  const PADDLE_HEIGHT = 14;
  const PADDLE_Y = CANVAS_HEIGHT - 40; // top edge of the paddle

  const BALL_RADIUS = 8;
  const BALL_BASE_SPEED = 340; // px/sec at level 1
  const BALL_SPEED_PER_LEVEL = 30; // px/sec added per level
  const BALL_MAX_SPEED = 700; // px/sec cap
  const BALL_LAUNCH_ANGLE = Math.PI / 5; // max angle from vertical at launch
  const PADDLE_BOUNCE_ANGLE = Math.PI / 3; // max angle from vertical off the paddle

  const BRICK_COLS = 12;
  const BRICK_ROWS_BASE = 4;
  const BRICK_ROWS_MAX = 8;
  const BRICK_TOP = 60;
  const BRICK_SIDE_MARGIN = 30;
  const BRICK_GAP = 6;
  const BRICK_HEIGHT = 22;

  const START_LIVES = 3;
  const MAX_COMBO_MULTIPLIER = 5;

  const BASE_POINTS = 10; // per point of brick toughness
  const LEVEL_POINT_FACTOR = 0.25; // +25% points per level

  // --- Small helpers ---------------------------------------------------------

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function ballSpeedForLevel(level) {
    return Math.min(BALL_MAX_SPEED, BALL_BASE_SPEED + (level - 1) * BALL_SPEED_PER_LEVEL);
  }

  function rowsForLevel(level) {
    return Math.min(BRICK_ROWS_MAX, BRICK_ROWS_BASE + Math.floor((level - 1) / 2));
  }

  function maxHitsForLevel(level) {
    return Math.min(3, 1 + Math.floor((level - 1) / 2));
  }

  function pointsForBrick(toughness, level) {
    const scaled = BASE_POINTS * toughness * (1 + (level - 1) * LEVEL_POINT_FACTOR);
    return Math.round(scaled);
  }

  function brickWidth() {
    const usable = CANVAS_WIDTH - 2 * BRICK_SIDE_MARGIN - (BRICK_COLS - 1) * BRICK_GAP;
    return usable / BRICK_COLS;
  }

  // --- Level generation ------------------------------------------------------

  function generateBricks(level) {
    const rows = rowsForLevel(level);
    const maxHits = maxHitsForLevel(level);
    const width = brickWidth();
    const bricks = [];
    for (let row = 0; row < rows; row++) {
      // Top rows are tougher: every third row loses one hit point.
      const hits = Math.max(1, maxHits - Math.floor(row / 3));
      for (let col = 0; col < BRICK_COLS; col++) {
        bricks.push({
          x: BRICK_SIDE_MARGIN + col * (width + BRICK_GAP),
          y: BRICK_TOP + row * (BRICK_HEIGHT + BRICK_GAP),
          width: width,
          height: BRICK_HEIGHT,
          hits: hits,
          maxHits: hits,
        });
      }
    }
    return bricks;
  }

  // --- State -------------------------------------------------------------------

  function createInitialState() {
    const state = {
      phase: 'ready', // 'ready' | 'playing' | 'game-over'
      level: 1,
      score: 0,
      lives: START_LIVES,
      combo: 0, // bricks destroyed since the last paddle hit
      paddle: {
        x: (CANVAS_WIDTH - PADDLE_WIDTH) / 2,
        y: PADDLE_Y,
        width: PADDLE_WIDTH,
        height: PADDLE_HEIGHT,
      },
      ball: { x: 0, y: 0, radius: BALL_RADIUS, vx: 0, vy: 0 },
      bricks: [],
      events: [], // reset on every step; consumed by the renderer
    };
    state.bricks = generateBricks(state.level);
    resetBallOnPaddle(state);
    return state;
  }

  function resetBallOnPaddle(state) {
    state.ball.x = state.paddle.x + state.paddle.width / 2;
    state.ball.y = state.paddle.y - state.ball.radius - 1;
    state.ball.vx = 0;
    state.ball.vy = 0;
    state.phase = 'ready';
  }

  function launchBall(state, random) {
    if (state.phase !== 'ready') {
      return false;
    }
    const rng = random || Math.random;
    const speed = ballSpeedForLevel(state.level);
    const angle = (rng() * 2 - 1) * BALL_LAUNCH_ANGLE;
    state.ball.vx = Math.sin(angle) * speed;
    state.ball.vy = -Math.cos(angle) * speed;
    state.phase = 'playing';
    return true;
  }

  // --- Paddle input -------------------------------------------------------------

  function movePaddleTo(state, x) {
    // Center the paddle on x (used by mouse/touch input).
    state.paddle.x = clamp(x - state.paddle.width / 2, 0, CANVAS_WIDTH - state.paddle.width);
  }

  function movePaddleBy(state, dx) {
    state.paddle.x = clamp(state.paddle.x + dx, 0, CANVAS_WIDTH - state.paddle.width);
  }

  // --- Simulation ------------------------------------------------------------------

  function step(state, dt) {
    state.events.length = 0;
    if (state.phase === 'game-over') {
      return state.events;
    }
    if (state.phase === 'ready') {
      // The ball rides on the paddle until it is launched.
      state.ball.x = state.paddle.x + state.paddle.width / 2;
      state.ball.y = state.paddle.y - state.ball.radius - 1;
      return state.events;
    }
    moveBall(state, dt);
    return state.events;
  }

  function moveBall(state, dt) {
    const ball = state.ball;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // Side walls.
    if (ball.x - ball.radius < 0) {
      ball.x = ball.radius;
      ball.vx = Math.abs(ball.vx);
    } else if (ball.x + ball.radius > CANVAS_WIDTH) {
      ball.x = CANVAS_WIDTH - ball.radius;
      ball.vx = -Math.abs(ball.vx);
    }

    // Top wall.
    if (ball.y - ball.radius < 0) {
      ball.y = ball.radius;
      ball.vy = Math.abs(ball.vy);
    }

    // Paddle (only while falling).
    if (ball.vy > 0 && circleIntersectsRect(ball, state.paddle)) {
      bounceOffPaddle(state);
    }

    // Bricks (at most one brick collision per step).
    for (let i = 0; i < state.bricks.length; i++) {
      const brick = state.bricks[i];
      if (circleIntersectsRect(ball, brick)) {
        bounceOffBrick(ball, brick);
        hitBrick(state, brick, i);
        break;
      }
    }

    // Bottom: the ball is lost.
    if (ball.y - ball.radius > CANVAS_HEIGHT) {
      loseLife(state);
    }
  }

  function circleIntersectsRect(ball, rect) {
    const closestX = clamp(ball.x, rect.x, rect.x + rect.width);
    const closestY = clamp(ball.y, rect.y, rect.y + rect.height);
    const dx = ball.x - closestX;
    const dy = ball.y - closestY;
    return dx * dx + dy * dy <= ball.radius * ball.radius;
  }

  function bounceOffPaddle(state) {
    const ball = state.ball;
    const paddle = state.paddle;
    const speed = ballSpeedForLevel(state.level);
    // -1 = hit the far left edge, 1 = hit the far right edge.
    const offset = clamp(
      (ball.x - (paddle.x + paddle.width / 2)) / (paddle.width / 2),
      -1,
      1
    );
    const angle = offset * PADDLE_BOUNCE_ANGLE;
    ball.vx = Math.sin(angle) * speed;
    ball.vy = -Math.cos(angle) * speed;
    ball.y = paddle.y - ball.radius - 0.01;
    state.combo = 0; // the combo resets when the ball touches the paddle
    state.events.push({ type: 'paddle-hit' });
  }

  function bounceOffBrick(ball, brick) {
    // Bounce off the side with the smallest overlap.
    const overlapLeft = ball.x + ball.radius - brick.x;
    const overlapRight = brick.x + brick.width - (ball.x - ball.radius);
    const overlapTop = ball.y + ball.radius - brick.y;
    const overlapBottom = brick.y + brick.height - (ball.y - ball.radius);
    const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
    if (minOverlap === overlapLeft) {
      ball.vx = -Math.abs(ball.vx);
      ball.x = brick.x - ball.radius;
    } else if (minOverlap === overlapRight) {
      ball.vx = Math.abs(ball.vx);
      ball.x = brick.x + brick.width + ball.radius;
    } else if (minOverlap === overlapTop) {
      ball.vy = -Math.abs(ball.vy);
      ball.y = brick.y - ball.radius;
    } else {
      ball.vy = Math.abs(ball.vy);
      ball.y = brick.y + brick.height + ball.radius;
    }
  }

  function hitBrick(state, brick, index) {
    brick.hits -= 1;
    if (brick.hits > 0) {
      state.events.push({ type: 'brick-damaged', brick: brick });
      return;
    }
    state.bricks.splice(index, 1);
    state.combo += 1;
    const multiplier = Math.min(MAX_COMBO_MULTIPLIER, state.combo);
    const points = pointsForBrick(brick.maxHits, state.level) * multiplier;
    state.score += points;
    state.events.push({
      type: 'brick-destroyed',
      brick: brick,
      points: points,
      combo: state.combo,
    });
    if (state.bricks.length === 0) {
      advanceLevel(state);
    }
  }

  function advanceLevel(state) {
    const completedLevel = state.level;
    state.level += 1;
    state.bricks = generateBricks(state.level);
    resetBallOnPaddle(state);
    state.events.push({
      type: 'level-complete',
      completedLevel: completedLevel,
      nextLevel: state.level,
    });
  }

  function loseLife(state) {
    const lostX = state.ball.x; // where the ball fell, for presentation effects
    state.lives -= 1;
    state.combo = 0;
    if (state.lives <= 0) {
      state.lives = 0;
      state.phase = 'game-over';
      state.events.push({ type: 'game-over', score: state.score, x: lostX });
    } else {
      resetBallOnPaddle(state);
      state.events.push({ type: 'life-lost', lives: state.lives, x: lostX });
    }
  }

  // --- Exports -----------------------------------------------------------------------

  exports.CANVAS_WIDTH = CANVAS_WIDTH;
  exports.CANVAS_HEIGHT = CANVAS_HEIGHT;
  exports.PADDLE_WIDTH = PADDLE_WIDTH;
  exports.PADDLE_HEIGHT = PADDLE_HEIGHT;
  exports.BALL_RADIUS = BALL_RADIUS;
  exports.BALL_BASE_SPEED = BALL_BASE_SPEED;
  exports.BALL_MAX_SPEED = BALL_MAX_SPEED;
  exports.BRICK_COLS = BRICK_COLS;
  exports.BRICK_ROWS_MAX = BRICK_ROWS_MAX;
  exports.START_LIVES = START_LIVES;
  exports.MAX_COMBO_MULTIPLIER = MAX_COMBO_MULTIPLIER;

  exports.createInitialState = createInitialState;
  exports.resetBallOnPaddle = resetBallOnPaddle;
  exports.launchBall = launchBall;
  exports.movePaddleTo = movePaddleTo;
  exports.movePaddleBy = movePaddleBy;
  exports.step = step;
  exports.generateBricks = generateBricks;
  exports.ballSpeedForLevel = ballSpeedForLevel;
  exports.rowsForLevel = rowsForLevel;
  exports.maxHitsForLevel = maxHitsForLevel;
  exports.pointsForBrick = pointsForBrick;
  exports.circleIntersectsRect = circleIntersectsRect;
})(typeof module !== 'undefined' && module.exports ? module.exports : (window.NeonBreakout = {}));
