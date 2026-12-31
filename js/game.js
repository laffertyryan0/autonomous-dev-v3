/*
 * Neon Breakout: game loop, input handling, and rendering.
 *
 * Load js/logic.js first; it defines window.NeonBreakout and contains all of
 * the game rules. This file drives the logic, draws the result, and handles
 * input plus the persisted high score.
 *
 * All visual effects (starfield, screen shake, ball trail, glow pulses) are
 * presentation-only and are driven from the event queue that js/logic.js
 * produces, so the game rules stay pure and headless-testable.
 */
(function () {
  'use strict';

  const logic = window.NeonBreakout;
  if (!logic) {
    throw new Error('js/logic.js must be loaded before js/game.js');
  }

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  if (canvas.width !== logic.CANVAS_WIDTH || canvas.height !== logic.CANVAS_HEIGHT) {
    canvas.width = logic.CANVAS_WIDTH;
    canvas.height = logic.CANVAS_HEIGHT;
  }

  const HIGH_SCORE_KEY = 'neon-breakout-high-score';
  const KEY_SPEED = 640; // paddle speed in px/sec for arrow keys
  const FIXED_DT = 1 / 60; // seconds per simulation step

  // --- Visual effect tuning ---------------------------------------------------

  const STAR_COUNT = 70; // drifting background stars
  const SHAKE_MARGIN = 24; // px of overscan so shakes never bare the edges
  const TRAIL_LENGTH = 12; // ball trail samples kept at once

  let state = logic.createInitialState();
  let highScore = loadHighScore();
  let newHighScore = false;
  let message = null;
  const particles = [];
  const keys = new Set();

  // Presentation-only effect state; none of this touches the game rules.
  const stars = [];
  const trail = [];
  const shake = { intensity: 0, duration: 0, elapsed: 0 };

  initStars();

  // --- High score -----------------------------------------------------------

  function loadHighScore() {
    try {
      return Number(window.localStorage.getItem(HIGH_SCORE_KEY)) || 0;
    } catch (err) {
      return 0; // storage can be unavailable, e.g. private browsing mode
    }
  }

  function saveHighScore(score) {
    try {
      window.localStorage.setItem(HIGH_SCORE_KEY, String(score));
    } catch (err) {
      // Ignore write failures; the high score just will not persist.
    }
  }

  // --- Input -------------------------------------------------------------------

  function primaryAction() {
    if (state.phase === 'ready') {
      logic.launchBall(state);
    } else if (state.phase === 'game-over') {
      newGame();
    }
  }

  function pointerX(clientX) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) {
      return 0;
    }
    return ((clientX - rect.left) / rect.width) * logic.CANVAS_WIDTH;
  }

  canvas.addEventListener('mousemove', function (event) {
    logic.movePaddleTo(state, pointerX(event.clientX));
  });

  canvas.addEventListener('mousedown', function (event) {
    event.preventDefault();
    primaryAction();
  });

  canvas.addEventListener('touchstart', function (event) {
    event.preventDefault();
    logic.movePaddleTo(state, pointerX(event.touches[0].clientX));
    primaryAction();
  }, { passive: false });

  canvas.addEventListener('touchmove', function (event) {
    event.preventDefault();
    logic.movePaddleTo(state, pointerX(event.touches[0].clientX));
  }, { passive: false });

  window.addEventListener('keydown', function (event) {
    switch (event.code) {
      case 'ArrowLeft':
      case 'ArrowRight':
        keys.add(event.code);
        event.preventDefault();
        break;
      case 'Space':
        event.preventDefault();
        if (!event.repeat) {
          primaryAction();
        }
        break;
      default:
        break;
    }
  });

  window.addEventListener('keyup', function (event) {
    keys.delete(event.code);
  });

  window.addEventListener('blur', function () {
    keys.clear();
  });

  // --- Game flow ------------------------------------------------------------------

  function newGame() {
    state = logic.createInitialState();
    particles.length = 0;
    trail.length = 0;
    message = null;
    newHighScore = false;
  }

  function showMessage(text, durationMs) {
    message = { text: text, until: window.performance.now() + durationMs };
  }

  function handleEvents(events) {
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      switch (event.type) {
        case 'brick-destroyed':
          spawnParticles(
            event.brick.x + event.brick.width / 2,
            event.brick.y + event.brick.height / 2,
            brickColor(event.brick.maxHits),
            14
          );
          triggerShake(2.5, 0.15);
          break;
        case 'level-complete':
          showMessage('LEVEL ' + event.nextLevel, 1500);
          triggerShake(5, 0.3);
          break;
        case 'life-lost':
          triggerShake(9, 0.35);
          break;
        case 'game-over':
          triggerShake(12, 0.5);
          if (state.score > highScore) {
            highScore = state.score;
            newHighScore = true;
            saveHighScore(highScore);
          }
          break;
        default:
          break;
      }
    }
  }

  // --- Screen shake ----------------------------------------------------------------

  function triggerShake(intensity, duration) {
    shake.intensity = Math.max(shake.intensity, intensity);
    shake.duration = Math.max(shake.duration, duration);
    shake.elapsed = 0;
  }

  function updateShake(dt) {
    if (shake.intensity === 0) {
      return;
    }
    shake.elapsed += dt;
    if (shake.elapsed >= shake.duration) {
      shake.intensity = 0;
      shake.duration = 0;
      shake.elapsed = 0;
    }
  }

  function shakeOffset() {
    if (shake.intensity === 0 || shake.duration === 0) {
      return { x: 0, y: 0 };
    }
    const remaining = Math.max(0, 1 - shake.elapsed / shake.duration);
    const magnitude = shake.intensity * remaining * remaining; // ease-out decay
    return {
      x: (Math.random() * 2 - 1) * magnitude,
      y: (Math.random() * 2 - 1) * magnitude,
    };
  }

  // --- Starfield ---------------------------------------------------------------------

  function initStars() {
    stars.length = 0;
    for (let i = 0; i < STAR_COUNT; i++) {
      stars.push({
        x: Math.random() * logic.CANVAS_WIDTH,
        y: Math.random() * logic.CANVAS_HEIGHT,
        size: 1 + Math.random() * 2,
        speed: 6 + Math.random() * 26, // px/sec drifting downward
        phase: Math.random() * Math.PI * 2, // twinkle offset
      });
    }
  }

  function updateStars(dt) {
    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      star.y += star.speed * dt;
      if (star.y > logic.CANVAS_HEIGHT + 2) {
        star.y = -2;
        star.x = Math.random() * logic.CANVAS_WIDTH;
      }
    }
  }

  function drawStars(now) {
    ctx.save();
    ctx.fillStyle = '#9adfff';
    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      const twinkle = 0.5 + 0.5 * Math.sin(now / 650 + star.phase);
      ctx.globalAlpha = 0.15 + 0.45 * twinkle;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
    ctx.restore();
  }

  // --- Ball trail ----------------------------------------------------------------------

  function updateTrail() {
    if (state.phase !== 'playing') {
      trail.length = 0; // no trail while the ball waits or the game is over
      return;
    }
    trail.push({ x: state.ball.x, y: state.ball.y });
    if (trail.length > TRAIL_LENGTH) {
      trail.shift();
    }
  }

  function drawTrail() {
    if (trail.length === 0) {
      return;
    }
    ctx.save();
    ctx.shadowColor = '#00f6ff';
    ctx.fillStyle = '#bfefff';
    for (let i = 0; i < trail.length; i++) {
      const point = trail[i];
      const t = (i + 1) / trail.length; // oldest sample -> 0, newest -> 1
      ctx.globalAlpha = 0.28 * t;
      ctx.shadowBlur = 8 * t;
      ctx.beginPath();
      ctx.arc(point.x, point.y, state.ball.radius * (0.25 + 0.65 * t), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // --- Particles ---------------------------------------------------------------------

  function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 180;
      particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: 0.5 + Math.random() * 0.5,
        size: 2 + Math.random() * 3,
        color: color,
      });
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i];
      particle.age += dt;
      if (particle.age >= particle.life) {
        particles.splice(i, 1);
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 240 * dt; // gravity
    }
  }

  // --- Update --------------------------------------------------------------------------

  function update(dt) {
    if (state.phase !== 'game-over') {
      if (keys.has('ArrowLeft')) {
        logic.movePaddleBy(state, -KEY_SPEED * dt);
      }
      if (keys.has('ArrowRight')) {
        logic.movePaddleBy(state, KEY_SPEED * dt);
      }
    }
    handleEvents(logic.step(state, dt));
    updateParticles(dt);
    updateStars(dt);
    updateShake(dt);
    if (message && window.performance.now() > message.until) {
      message = null;
    }
  }

  // --- Rendering -------------------------------------------------------------------------

  function brickColor(hits) {
    if (hits >= 3) {
      return '#ffe600'; // yellow: toughest
    }
    if (hits === 2) {
      return '#ff2fd6'; // magenta
    }
    return '#00f6ff'; // cyan: weakest
  }

  function render(now) {
    const offset = shakeOffset();

    // Shaken world: background, stars, bricks, trail, particles, paddle, ball.
    ctx.setTransform(1, 0, 0, 1, offset.x, offset.y);
    drawBackground();
    drawStars(now);
    drawBricks();
    drawTrail();
    drawParticles();
    drawPaddle(now);
    drawBall();

    // The HUD and overlays stay steady so they remain readable mid-shake.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawHud();
    drawOverlay(now);
  }

  function drawBackground() {
    const background = ctx.createRadialGradient(
      logic.CANVAS_WIDTH / 2,
      logic.CANVAS_HEIGHT / 2,
      60,
      logic.CANVAS_WIDTH / 2,
      logic.CANVAS_HEIGHT / 2,
      520
    );
    background.addColorStop(0, '#0b1030');
    background.addColorStop(1, '#05060f');
    ctx.fillStyle = background;
    // Overscan so screen shake never reveals bare canvas edges.
    ctx.fillRect(
      -SHAKE_MARGIN,
      -SHAKE_MARGIN,
      logic.CANVAS_WIDTH + 2 * SHAKE_MARGIN,
      logic.CANVAS_HEIGHT + 2 * SHAKE_MARGIN
    );
  }

  function drawBricks() {
    ctx.save();
    ctx.shadowBlur = 12;
    for (let i = 0; i < state.bricks.length; i++) {
      const brick = state.bricks[i];
      const color = brickColor(brick.hits);
      ctx.shadowColor = color;
      ctx.fillStyle = color;
      ctx.fillRect(brick.x, brick.y, brick.width, brick.height);
    }
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    ctx.shadowBlur = 8;
    for (let i = 0; i < particles.length; i++) {
      const particle = particles[i];
      ctx.globalAlpha = 1 - particle.age / particle.life;
      ctx.shadowColor = particle.color;
      ctx.fillStyle = particle.color;
      ctx.fillRect(
        particle.x - particle.size / 2,
        particle.y - particle.size / 2,
        particle.size,
        particle.size
      );
    }
    ctx.restore();
  }

  function drawPaddle(now) {
    const paddle = state.paddle;
    ctx.save();
    ctx.shadowColor = '#00f6ff';
    ctx.shadowBlur = 14 + 6 * Math.sin(now / 260); // gentle glow pulse
    const gradient = ctx.createLinearGradient(paddle.x, 0, paddle.x + paddle.width, 0);
    gradient.addColorStop(0, '#00f6ff');
    gradient.addColorStop(0.5, '#9affff');
    gradient.addColorStop(1, '#00f6ff');
    ctx.fillStyle = gradient;
    ctx.fillRect(paddle.x, paddle.y, paddle.width, paddle.height);
    ctx.restore();
  }

  function drawBall() {
    const ball = state.ball;
    ctx.save();
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 20;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawHud() {
    ctx.save();
    ctx.font = 'bold 14px monospace';
    ctx.textBaseline = 'top';
    ctx.shadowBlur = 8;

    ctx.shadowColor = '#00f6ff';
    ctx.fillStyle = '#bfefff';
    ctx.textAlign = 'left';
    ctx.fillText('SCORE ' + state.score, 16, 10);
    ctx.textAlign = 'center';
    ctx.fillText('LEVEL ' + state.level, logic.CANVAS_WIDTH / 2, 10);
    ctx.textAlign = 'right';
    ctx.fillText('HI ' + Math.max(highScore, state.score), logic.CANVAS_WIDTH - 16, 10);

    ctx.shadowColor = '#ff2fd6';
    ctx.fillStyle = '#ff2fd6';
    for (let i = 0; i < state.lives; i++) {
      ctx.beginPath();
      ctx.arc(22 + i * 18, 36, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (state.combo > 1) {
      ctx.shadowColor = '#ffe600';
      ctx.fillStyle = '#ffe600';
      ctx.textAlign = 'right';
      ctx.fillText(
        'COMBO x' + Math.min(state.combo, logic.MAX_COMBO_MULTIPLIER),
        logic.CANVAS_WIDTH - 16,
        30
      );
    }
    ctx.restore();
  }

  function drawOverlay(now) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (state.phase === 'ready') {
      const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(now / 450));
      ctx.font = 'bold 15px monospace';
      ctx.fillStyle = 'rgba(191, 239, 255, ' + pulse.toFixed(3) + ')';
      ctx.shadowColor = '#00f6ff';
      ctx.shadowBlur = 10;
      ctx.fillText(
        'CLICK, TAP, OR PRESS SPACE TO LAUNCH',
        logic.CANVAS_WIDTH / 2,
        logic.CANVAS_HEIGHT - 120
      );
    } else if (state.phase === 'game-over') {
      ctx.fillStyle = 'rgba(5, 6, 15, 0.78)';
      ctx.fillRect(0, 0, logic.CANVAS_WIDTH, logic.CANVAS_HEIGHT);

      ctx.font = 'bold 44px monospace';
      ctx.fillStyle = '#ff2fd6';
      ctx.shadowColor = '#ff2fd6';
      ctx.shadowBlur = 24;
      ctx.fillText('GAME OVER', logic.CANVAS_WIDTH / 2, logic.CANVAS_HEIGHT / 2 - 48);

      ctx.font = 'bold 18px monospace';
      ctx.fillStyle = '#bfefff';
      ctx.shadowColor = '#00f6ff';
      ctx.shadowBlur = 8;
      ctx.fillText('SCORE ' + state.score, logic.CANVAS_WIDTH / 2, logic.CANVAS_HEIGHT / 2);

      if (newHighScore && state.score > 0) {
        ctx.fillStyle = '#ffe600';
        ctx.shadowColor = '#ffe600';
        ctx.fillText('NEW HIGH SCORE!', logic.CANVAS_WIDTH / 2, logic.CANVAS_HEIGHT / 2 + 28);
      }

      ctx.fillStyle = '#bfefff';
      ctx.shadowColor = '#00f6ff';
      ctx.fillText(
        'CLICK OR PRESS SPACE TO PLAY AGAIN',
        logic.CANVAS_WIDTH / 2,
        logic.CANVAS_HEIGHT / 2 + 60
      );
    }

    if (message) {
      ctx.font = 'bold 30px monospace';
      ctx.fillStyle = '#ffe600';
      ctx.shadowColor = '#ffe600';
      ctx.shadowBlur = 16;
      ctx.fillText(message.text, logic.CANVAS_WIDTH / 2, logic.CANVAS_HEIGHT / 2);
    }
    ctx.restore();
  }

  // --- Main loop ---------------------------------------------------------------------------

  let lastTime = window.performance.now();
  let accumulator = 0;

  function frame(now) {
    accumulator += Math.min((now - lastTime) / 1000, 0.25);
    lastTime = now;
    while (accumulator >= FIXED_DT) {
      update(FIXED_DT);
      accumulator -= FIXED_DT;
    }
    updateTrail();
    render(now);
    window.requestAnimationFrame(frame);
  }

  window.requestAnimationFrame(frame);
})();
