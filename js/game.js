/*
 * Neon Breakout: game loop, input handling, rendering, and sound.
 *
 * Load js/logic.js first; it defines window.NeonBreakout and contains all of
 * the game rules. This file drives the logic, draws the result, handles
 * input, plays sound effects, and manages the persisted high score.
 *
 * All sounds are synthesized with the Web Audio API, so the game ships no
 * audio files. Like the visual effects (starfield, screen shake, ball trail,
 * glow pulses, brick spawn/destroy animations, particles), they are
 * presentation-only and are driven from the event queue that js/logic.js
 * produces, so the game rules stay pure and headless-testable. The CRT
 * scanline overlay is plain CSS in index.html.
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

  const BRICK_SPAWN_MS = 280; // brick pop-in animation duration
  const BRICK_DEATH_MS = 200; // destroyed-brick fade-out duration
  const BRICK_FLASH_MS = 90; // white flash on a damaged tough brick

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
  const brickFx = new Map(); // brick -> { bornAt, delay, flashUntil }
  const dyingBricks = []; // snapshots of destroyed bricks, animating out

  initStars();

  // --- Small helpers -----------------------------------------------------------

  function clamp01(value) {
    return Math.min(1, Math.max(0, value));
  }

  // Ease-out with a slight overshoot; used for the brick pop-in.
  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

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

  // --- Sound -------------------------------------------------------------------

  /*
   * Every sound is synthesized with the Web Audio API (oscillators, noise
   * bursts, envelopes), so the game ships no audio files. Browsers block
   * audio until a user gesture, so the AudioContext is created and resumed
   * lazily from input handlers. Like all other effects, sounds are
   * presentation-only and are driven from the logic event queue; the tested
   * rules in js/logic.js are untouched.
   */

  const SOUND_ENABLED_KEY = 'neon-breakout-sound-enabled';

  const soundToggle = document.getElementById('sound-toggle');
  let audioContext = null;
  let soundEnabled = loadSoundEnabled();
  let ballTouchingWall = false; // for inferring wall bounces, see below

  function loadSoundEnabled() {
    try {
      const stored = window.localStorage.getItem(SOUND_ENABLED_KEY);
      return stored === null ? true : stored !== 'false';
    } catch (err) {
      return true; // storage can be unavailable, e.g. private browsing mode
    }
  }

  function saveSoundEnabled(enabled) {
    try {
      window.localStorage.setItem(SOUND_ENABLED_KEY, String(enabled));
    } catch (err) {
      // Ignore write failures; the preference just will not persist.
    }
  }

  // Create/resume the AudioContext; safe to call from any input handler.
  function ensureAudio() {
    if (!soundEnabled) {
      return null;
    }
    if (!audioContext) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) {
        return null; // no Web Audio support; the game simply stays silent
      }
      audioContext = new AudioContext();
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume();
    }
    return audioContext;
  }

  // A synthesized tone: an oscillator with an optional pitch glide and an
  // exponential decay envelope. All options are optional except from and
  // duration; delay schedules the tone slightly in the future.
  function playTone(options) {
    const audio = ensureAudio();
    if (!audio) {
      return;
    }
    const start = audio.currentTime + (options.delay || 0);
    const duration = options.duration;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = options.type || 'square';
    oscillator.frequency.setValueAtTime(options.from, start);
    if (options.to !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, options.to), start + duration);
    }
    const peak = options.volume !== undefined ? options.volume : 0.12;
    gain.gain.setValueAtTime(peak, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  // A short burst of low-pass filtered white noise, for thuds and impacts.
  function playNoise(options) {
    const audio = ensureAudio();
    if (!audio) {
      return;
    }
    const start = audio.currentTime + (options.delay || 0);
    const duration = options.duration;
    const sampleCount = Math.max(1, Math.floor(audio.sampleRate * duration));
    const buffer = audio.createBuffer(1, sampleCount, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const source = audio.createBufferSource();
    source.buffer = buffer;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = options.cutoff !== undefined ? options.cutoff : 1200;
    const gain = audio.createGain();
    const peak = options.volume !== undefined ? options.volume : 0.15;
    gain.gain.setValueAtTime(peak, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audio.destination);
    source.start(start);
    source.stop(start + duration);
  }

  const sounds = {
    launch: function () {
      playTone({ type: 'square', from: 200, to: 520, duration: 0.12, volume: 0.1 });
    },
    paddleHit: function () {
      playTone({ type: 'triangle', from: 220, to: 150, duration: 0.06, volume: 0.14 });
    },
    wallBounce: function () {
      playTone({ type: 'triangle', from: 340, to: 290, duration: 0.045, volume: 0.07 });
    },
    brickDamaged: function () {
      playNoise({ duration: 0.07, cutoff: 900, volume: 0.16 });
      playTone({ type: 'square', from: 150, to: 100, duration: 0.07, volume: 0.08 });
    },
    brickDestroyed: function (combo) {
      // The blip climbs a semitone per combo brick, capped at one octave.
      const semitones = Math.min(combo - 1, 12);
      const base = 420 * Math.pow(2, semitones / 12);
      playTone({ type: 'square', from: base, to: base * 1.5, duration: 0.09, volume: 0.11 });
      playNoise({ duration: 0.1, cutoff: 2600, volume: 0.1 });
    },
    lifeLost: function () {
      playTone({ type: 'sawtooth', from: 300, to: 70, duration: 0.45, volume: 0.14 });
    },
    gameOver: function () {
      playTone({ type: 'sawtooth', from: 260, to: 55, duration: 0.9, volume: 0.16 });
    },
    levelStart: function (level) {
      // A quick ascending arpeggio; each level starts a semitone higher.
      const notes = [0, 4, 7, 12];
      const offset = Math.min(level - 1, 12);
      for (let i = 0; i < notes.length; i++) {
        playTone({
          type: 'square',
          from: 330 * Math.pow(2, (notes[i] + offset) / 12),
          duration: 0.12,
          volume: 0.09,
          delay: i * 0.09,
        });
      }
    },
  };

  function updateSoundToggle() {
    if (!soundToggle) {
      return;
    }
    soundToggle.textContent = soundEnabled ? 'SOUND ON' : 'SOUND OFF';
    soundToggle.setAttribute('aria-pressed', String(soundEnabled));
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    saveSoundEnabled(soundEnabled);
    if (soundEnabled) {
      ensureAudio(); // the toggle is a user gesture, so audio may start now
      playTone({ type: 'triangle', from: 440, to: 660, duration: 0.08, volume: 0.1 });
    } else if (audioContext && audioContext.state === 'running') {
      audioContext.suspend();
    }
    updateSoundToggle();
  }

  if (soundToggle) {
    soundToggle.addEventListener('click', function () {
      toggleSound();
      soundToggle.blur(); // so Space keeps launching the ball, not the button
    });
  }
  updateSoundToggle();

  // The logic does not emit wall-bounce events, so the sound is inferred here
  // instead: on the frame a wall bounce happens the ball is clamped flush to
  // the wall, and it leaves the wall again on the following frames.
  function updateWallBounceSound() {
    if (state.phase !== 'playing') {
      ballTouchingWall = false;
      return;
    }
    const ball = state.ball;
    const touching =
      ball.x - ball.radius <= 0.5 ||
      ball.x + ball.radius >= logic.CANVAS_WIDTH - 0.5 ||
      ball.y - ball.radius <= 0.5;
    if (touching && !ballTouchingWall) {
      sounds.wallBounce();
    }
    ballTouchingWall = touching;
  }

  // --- Input -------------------------------------------------------------------

  function primaryAction() {
    ensureAudio(); // input handlers count as user gestures, so audio may start
    if (state.phase === 'ready') {
      if (logic.launchBall(state)) {
        sounds.launch();
      }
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
      case 'KeyM':
        event.preventDefault();
        if (!event.repeat) {
          toggleSound();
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
    brickFx.clear();
    dyingBricks.length = 0;
    message = null;
    newHighScore = false;
    sounds.levelStart(1);
  }

  function showMessage(text, durationMs) {
    message = { text: text, until: window.performance.now() + durationMs };
  }

  function handleEvents(events) {
    const now = window.performance.now();
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      switch (event.type) {
        case 'brick-damaged': {
          const fx = brickFx.get(event.brick);
          if (fx) {
            fx.flashUntil = now + BRICK_FLASH_MS;
          }
          sounds.brickDamaged();
          spawnParticles(
            event.brick.x + event.brick.width / 2,
            event.brick.y + event.brick.height / 2,
            brickColor(event.brick.maxHits),
            6,
            { kinds: ['spark'], speedMin: 60, speedMax: 200, gravity: 40, lifeMin: 0.15, lifeMax: 0.4 }
          );
          break;
        }
        case 'brick-destroyed': {
          const brick = event.brick;
          const color = brickColor(brick.maxHits);
          brickFx.delete(brick);
          dyingBricks.push({
            x: brick.x,
            y: brick.y,
            width: brick.width,
            height: brick.height,
            color: color,
            startedAt: now,
          });
          sounds.brickDestroyed(event.combo);
          spawnParticles(
            brick.x + brick.width / 2,
            brick.y + brick.height / 2,
            color,
            10,
            { kinds: ['square', 'circle'] }
          );
          spawnParticles(
            brick.x + brick.width / 2,
            brick.y + brick.height / 2,
            color,
            8,
            { kinds: ['spark'], speedMin: 120, speedMax: 320, gravity: 40, lifeMin: 0.2, lifeMax: 0.5 }
          );
          triggerShake(2.5, 0.15);
          break;
        }
        case 'level-complete':
          brickFx.clear(); // the new grid pops in fresh
          celebrate();
          showMessage('LEVEL ' + event.nextLevel, 1500);
          triggerShake(5, 0.3);
          sounds.levelStart(event.nextLevel);
          break;
        case 'life-lost':
          // Sparks erupt where the ball fell off the bottom.
          spawnParticles(
            event.x,
            logic.CANVAS_HEIGHT - 6,
            '#ff2fd6',
            12,
            { kinds: ['spark', 'circle'], angle: -Math.PI / 2, spread: Math.PI, speedMin: 80, speedMax: 260, gravity: 300, lifeMin: 0.3, lifeMax: 0.6 }
          );
          triggerShake(9, 0.35);
          sounds.lifeLost();
          break;
        case 'game-over':
          spawnParticles(
            event.x,
            logic.CANVAS_HEIGHT - 6,
            '#ff2fd6',
            18,
            { kinds: ['spark', 'circle'], angle: -Math.PI / 2, spread: Math.PI * 1.2, speedMin: 60, speedMax: 300, gravity: 260, lifeMin: 0.4, lifeMax: 0.9 }
          );
          triggerShake(12, 0.5);
          sounds.gameOver();
          if (state.score > highScore) {
            highScore = state.score;
            newHighScore = true;
            saveHighScore(highScore);
          }
          break;
        case 'paddle-hit':
          spawnParticles(
            state.ball.x,
            state.ball.y,
            '#00f6ff',
            6,
            { kinds: ['spark'], angle: -Math.PI / 2, spread: Math.PI * 0.8, speedMin: 60, speedMax: 180, gravity: 60, lifeMin: 0.15, lifeMax: 0.35 }
          );
          sounds.paddleHit();
          break;
        default:
          break;
      }
    }
  }

  // Fireworks-like bursts to celebrate a cleared level.
  function celebrate() {
    const colors = ['#00f6ff', '#ff2fd6', '#ffe600', '#9affff'];
    for (let i = 0; i < 3; i++) {
      spawnParticles(
        logic.CANVAS_WIDTH * (0.25 + 0.25 * i),
        logic.CANVAS_HEIGHT * 0.55,
        colors[i % colors.length],
        14,
        {
          kinds: ['square', 'circle', 'spark'],
          angle: -Math.PI / 2,
          spread: Math.PI * 0.9,
          speedMin: 120,
          speedMax: 340,
          gravity: 170,
          lifeMin: 0.6,
          lifeMax: 1.2,
        }
      );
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

  /*
   * Particles come in three kinds:
   *   'square' - chunky debris that falls with gravity
   *   'circle' - round glowing motes
   *   'spark'  - streaks drawn along their direction of travel
   * The options object tunes the spawn; every field is optional.
   */
  function spawnParticles(x, y, color, count, options) {
    const opts = options || {};
    const kinds = opts.kinds || ['square'];
    const baseAngle = opts.angle !== undefined ? opts.angle : 0;
    const spread = opts.spread !== undefined ? opts.spread : Math.PI * 2;
    const speedMin = opts.speedMin !== undefined ? opts.speedMin : 40;
    const speedMax = opts.speedMax !== undefined ? opts.speedMax : 220;
    const gravity = opts.gravity !== undefined ? opts.gravity : 240;
    const lifeMin = opts.lifeMin !== undefined ? opts.lifeMin : 0.5;
    const lifeMax = opts.lifeMax !== undefined ? opts.lifeMax : 1.0;
    for (let i = 0; i < count; i++) {
      const angle = baseAngle - spread / 2 + Math.random() * spread;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: lifeMin + Math.random() * (lifeMax - lifeMin),
        size: kind === 'spark' ? 1 + Math.random() * 1.5 : 2 + Math.random() * 3,
        color: color,
        kind: kind,
        gravity: gravity,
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
      particle.vy += particle.gravity * dt;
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
    updateWallBounceSound();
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
    drawBricks(now);
    drawDyingBricks(now);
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

  // Staggered pop-in delay for a freshly generated brick grid.
  function brickSpawnDelay(index) {
    const row = Math.floor(index / logic.BRICK_COLS);
    const col = index % logic.BRICK_COLS;
    return col * 24 + row * 65; // sweeps across each row, row by row
  }

  function drawBricks(now) {
    ctx.save();
    ctx.shadowBlur = 12;
    for (let i = 0; i < state.bricks.length; i++) {
      const brick = state.bricks[i];
      let fx = brickFx.get(brick);
      if (!fx) {
        fx = { bornAt: now, delay: brickSpawnDelay(i), flashUntil: 0 };
        brickFx.set(brick, fx);
      }
      const color = brickColor(brick.hits);
      const progress = clamp01((now - fx.bornAt - fx.delay) / BRICK_SPAWN_MS);
      ctx.save();
      if (progress < 1) {
        // Pop in with a slight overshoot, centered on the brick.
        const scale = easeOutBack(progress);
        const cx = brick.x + brick.width / 2;
        const cy = brick.y + brick.height / 2;
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.translate(-cx, -cy);
        ctx.globalAlpha = Math.min(1, progress * 2);
      }
      ctx.shadowColor = color;
      ctx.fillStyle = color;
      ctx.fillRect(brick.x, brick.y, brick.width, brick.height);
      if (now < fx.flashUntil) {
        // Tough bricks flash white when damaged but not destroyed.
        ctx.globalAlpha = (0.9 * (fx.flashUntil - now)) / BRICK_FLASH_MS;
        ctx.shadowColor = '#ffffff';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(brick.x, brick.y, brick.width, brick.height);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // Destroyed bricks swell and fade out while their debris flies.
  function drawDyingBricks(now) {
    for (let i = dyingBricks.length - 1; i >= 0; i--) {
      const dying = dyingBricks[i];
      const progress = (now - dying.startedAt) / BRICK_DEATH_MS;
      if (progress >= 1) {
        dyingBricks.splice(i, 1);
        continue;
      }
      const scale = 1 + 0.35 * progress;
      ctx.save();
      ctx.globalAlpha = 1 - progress;
      ctx.shadowColor = dying.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = dying.color;
      ctx.translate(dying.x + dying.width / 2, dying.y + dying.height / 2);
      ctx.scale(scale, scale);
      ctx.fillRect(-dying.width / 2, -dying.height / 2, dying.width, dying.height);
      ctx.restore();
    }
  }

  function drawParticles() {
    ctx.save();
    ctx.shadowBlur = 8;
    for (let i = 0; i < particles.length; i++) {
      const particle = particles[i];
      ctx.globalAlpha = Math.max(0, 1 - particle.age / particle.life);
      ctx.shadowColor = particle.color;
      if (particle.kind === 'spark') {
        // Streak along the direction of travel.
        const speed = Math.hypot(particle.vx, particle.vy) || 1;
        const length = Math.min(22, 6 + speed * 0.05);
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = particle.size;
        ctx.beginPath();
        ctx.moveTo(particle.x, particle.y);
        ctx.lineTo(
          particle.x - (particle.vx / speed) * length,
          particle.y - (particle.vy / speed) * length
        );
        ctx.stroke();
      } else if (particle.kind === 'circle') {
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = particle.color;
        ctx.fillRect(
          particle.x - particle.size / 2,
          particle.y - particle.size / 2,
          particle.size,
          particle.size
        );
      }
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
