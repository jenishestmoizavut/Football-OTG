(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // UI elements
  const scoreYouEl = document.getElementById('score-you');
  const scoreAiEl = document.getElementById('score-ai');
  const clockEl = document.getElementById('match-clock');
  const matchStateEl = document.getElementById('match-state');
  const overlayEl = document.getElementById('overlay');
  const overlayTitleEl = document.getElementById('overlay-title');
  const overlaySubtitleEl = document.getElementById('overlay-subtitle');
  const overlayStatsEl = document.getElementById('overlay-stats');
  const startBtn = document.getElementById('start-btn');
  const resetBtn = document.getElementById('reset-btn');
  const difficultySelect = document.getElementById('difficulty-select');
  const difficultyPill = document.getElementById('difficulty-pill');
  const mouseToggleBtn = document.getElementById('mouse-toggle');
  const soundToggleBtn = document.getElementById('sound-toggle');
  const controlsToggleBtn = document.getElementById('controls-toggle');
  const controlsDrawer = document.getElementById('controls-drawer');
  const controlsCloseBtn = document.getElementById('controls-close');
  const labelYouEl = document.getElementById('label-you');
  const labelAiEl = document.getElementById('label-ai');
  const onlineBtn = document.getElementById('online-btn');
  const hostBtn = document.getElementById('host-btn');
  const joinBtn = document.getElementById('join-btn');
  const joinCodeInput = document.getElementById('join-code-input');
  const onlineSetupEl = document.getElementById('online-setup');
  const onlineStatusEl = document.getElementById('online-status');
  const onlineStatusTextEl = document.getElementById('online-status-text');
  const roomCodeRowEl = document.getElementById('room-code-row');
  const roomCodeDisplayEl = document.getElementById('room-code-display');
  const copyCodeBtn = document.getElementById('copy-code-btn');
  const cancelOnlineBtn = document.getElementById('cancelOnlineBtn') || document.getElementById('cancel-online-btn');
  const tutorialBtn = document.getElementById('tutorial-btn');
  const tutorialBannerEl = document.getElementById('tutorial-banner');
  const tutorialStepBadgeEl = document.getElementById('tutorial-step-badge');
  const tutorialTextEl = document.getElementById('tutorial-text');
  const tutorialSkipBtn = document.getElementById('tutorial-skip-btn');

  // Pitch constants (logical 660 x 700)
  const W = canvas.width;
  const H = canvas.height;
  const PITCH = {
    left: 24,
    right: W - 24,
    top: 34,
    bottom: H - 34,
    width: W - 48,
    height: H - 68,
    cx: W / 2,
    cy: H / 2,
  };
  const GOAL_WIDTH = 144;
  const GOAL_LEFT = PITCH.cx - GOAL_WIDTH / 2;
  const GOAL_RIGHT = PITCH.cx + GOAL_WIDTH / 2;
  const GOAL_DEPTH = 22;
  const POST_RADIUS = 5;

  const MATCH_DURATION = 120; // 2 minutes
  const DOUBLE_TAP_WINDOW_MS = 185;

  const DIFFICULTY = {
    easy: { aiSpeed: 68, aiReact: 0.4, gkSpeed: 65, gkDive: 105, aiPassAcc: 0.65, tackleRate: 0.45, thinkDelay: 0.34, gkThinkDelay: 0.22 },
    pro: { aiSpeed: 84, aiReact: 0.65, gkSpeed: 82, gkDive: 130, aiPassAcc: 0.8, tackleRate: 0.65, thinkDelay: 0.22, gkThinkDelay: 0.14 },
    legend: { aiSpeed: 102, aiReact: 0.85, gkSpeed: 100, gkDive: 160, aiPassAcc: 0.92, tackleRate: 0.85, thinkDelay: 0.13, gkThinkDelay: 0.08 },
  };

  // Web Audio SFX (100% offline, zero external assets)
  class SoundFX {
    constructor() {
      this.enabled = true;
      this.ctx = null;
    }
    ensure() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    tone(freq, duration, type = 'sine', gainVal = 0.08, slideTo = null) {
      const c = this.ensure();
      if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(gainVal, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + duration);
    }
    kick(power = false) {
      this.tone(power ? 130 : 145, power ? 0.14 : 0.08, 'sine', power ? 0.14 : 0.09, 45);
    }
    whistle() {
      this.tone(860, 0.11, 'sine', 0.032, 940);
      setTimeout(() => this.tone(900, 0.16, 'sine', 0.03, 820), 115);
    }
    post() {
      this.tone(250, 0.16, 'triangle', 0.08, 160);
    }
    save() {
      this.tone(185, 0.1, 'sine', 0.09, 95);
    }
    goal() {
      [261.6, 329.6, 392.0, 523.2].forEach((f, i) => {
        setTimeout(() => this.tone(f, 0.24, 'sine', 0.07), i * 90);
      });
    }
  }

  const sfx = new SoundFX();

  // Game state
  const state = {
    mode: 'menu', // 'menu' | 'playing' | 'goal' | 'fulltime'
    scoreYou: 0,
    scoreAi: 0,
    timeLeft: MATCH_DURATION,
    goalTimer: 0,
    lastScorer: null,
    bannerText: '',
    bannerSub: '',
    mouseFollow: true,
    difficulty: 'pro',
    setPiece: null,
    stats: { shotsYou: 0, shotsAi: 0, savesYou: 0, savesAi: 0, tacklesYou: 0 },
  };

  // Input state
  const keys = new Set();
  const mouse = { x: PITCH.cx, y: PITCH.cy, active: false };
  let pendingArrow = null; // { dirX, dirY, key, timerId }

  // Entities
  const ball = {
    x: PITCH.cx,
    y: PITCH.cy,
    vx: 0,
    vy: 0,
    radius: 7.5,
    owner: null,
    pickupCooldown: 0,
    lastTouchTeam: null,
    trail: [],
  };

  let players = [];
  let focusedPlayer = null;
  let p2FocusedPlayer = null;
  let lastFrameTime = performance.now();

  function isInteractiveMode() {
    return state.mode === 'playing' || state.mode === 'tutorial' || state.mode === 'setpiece';
  }

  // Tutorial state & real-time progression
  const tutorial = {
    step: 0,
    movedDist: 0,
    prevFocusId: null,
    passed: false,
    switched: false,
    shotsBefore: 0,
    tacklesBefore: 0,
    waitTimer: 0,
    stepDone: false,
    doneTimer: 0,
  };

  function startTutorial() {
    if (net.role !== 'offline') cleanupOnline();
    state.mode = 'tutorial';
    overlayEl.classList.add('hidden');
    tutorialBannerEl.classList.remove('hidden');
    tutorialBtn.classList.add('active');
    setupTutorialStep(1);
    updateHud();
  }

  function track(name, params = {}) {
    try { window.trackOtgEvent?.(name, params); } catch {}
  }

  function finishTutorial(skipped = false) {
    track('tutorial_complete', { skipped });
    try { localStorage.setItem('football_otg_tutorial_done', '1'); } catch {}
    tutorialBannerEl.classList.add('hidden');
    tutorialBtn.classList.remove('active');
    createTeamPlayers();
    resetPositions('you');
    state.mode = 'menu';
    overlayTitleEl.textContent = skipped ? 'Football OTG' : 'Tutorial Complete!';
    overlaySubtitleEl.textContent = skipped
      ? '4v4 Street-Style Vertical Pitch'
      : 'You mastered the controls—ready for kickoff!';
    overlayStatsEl.classList.add('hidden');
    startBtn.classList.remove('hidden');
    startBtn.textContent = 'Kick Off vs AI';
    overlayEl.classList.remove('hidden');
    updateHud();
  }

  function setupTutorialStep(step) {
    tutorial.step = step;
    tutorial.waitTimer = 0;
    tutorial.stepDone = false;
    tutorial.doneTimer = 0;
    tutorial.passed = false;
    tutorial.switched = false;
    mouse.active = false;
    ball.vx = 0;
    ball.vy = 0;
    ball.trail = [];
    ball.pickupCooldown = 0;

    const p10 = {
      id: 'you-2', team: 'you', role: 'center', num: 10,
      homeX: PITCH.cx, homeY: PITCH.cy + 60,
      x: PITCH.cx, y: PITCH.cy + 60, vx: 0, vy: 0,
      angle: -Math.PI / 2, radius: 13, baseSpeed: 98,
      tackleCd: 0, lungeCd: 0, lungeTimer: 0, stride: 0,
    };

    if (step === 1) {
      tutorialStepBadgeEl.textContent = 'STEP 1 / 5 • MOVE & DRIBBLE';
      tutorialTextEl.textContent = 'Move your player with your Mouse or WASD.';
      players = [p10];
      focusedPlayer = p10;
      ball.owner = p10;
      tutorial.startX = p10.x;
      tutorial.startY = p10.y;
      tutorial.movedDist = 0;
    } else if (step === 2) {
      tutorialStepBadgeEl.textContent = 'STEP 2 / 5 • PASS';
      tutorialTextEl.textContent = 'Left-Click toward teammate #7 (or tap Right Arrow) to Pass!';
      p10.x = PITCH.cx - 80;
      p10.y = PITCH.cy + 40;
      const p7 = {
        id: 'you-1', team: 'you', role: 'right', num: 7,
        homeX: PITCH.cx + 135, homeY: PITCH.cy - 20,
        x: PITCH.cx + 135, y: PITCH.cy - 20, vx: 0, vy: 0,
        angle: -Math.PI / 2, radius: 13, baseSpeed: 94,
        tackleCd: 0, lungeCd: 0, lungeTimer: 0, stride: 0,
      };
      players = [p10, p7];
      focusedPlayer = p10;
      ball.owner = p10;
    } else if (step === 3) {
      tutorialStepBadgeEl.textContent = 'STEP 3 / 5 • SWITCH PLAYER';
      tutorialTextEl.textContent = 'Press Shift (or Left-Click a teammate off-ball) to Switch!';
      p10.x = PITCH.cx - 90;
      p10.y = PITCH.cy + 50;
      const p7 = {
        id: 'you-1', team: 'you', role: 'right', num: 7,
        homeX: PITCH.cx + 90, homeY: PITCH.cy - 30,
        x: PITCH.cx + 90, y: PITCH.cy - 30, vx: 0, vy: 0,
        angle: -Math.PI / 2, radius: 13, baseSpeed: 94,
        tackleCd: 0, lungeCd: 0, lungeTimer: 0, stride: 0,
      };
      players = [p10, p7];
      focusedPlayer = p10;
      tutorial.prevFocusId = p10.id;
      ball.owner = null;
      ball.x = PITCH.cx + 20;
      ball.y = PITCH.cy + 80;
    } else if (step === 4) {
      tutorialStepBadgeEl.textContent = 'STEP 4 / 5 • SHOOT';
      tutorialTextEl.textContent = 'Aim at the top goal and press Space (or Right-Click) to Shoot!';
      p10.x = PITCH.cx;
      p10.y = PITCH.top + 190;
      const gk = {
        id: 'ai-gk', team: 'ai', role: 'gk', num: 1,
        homeX: PITCH.cx, homeY: PITCH.top + 20,
        x: PITCH.cx, y: PITCH.top + 20, vx: 0, vy: 0,
        angle: Math.PI / 2, radius: 14, baseSpeed: 65,
        tackleCd: 0, lungeCd: 0, lungeTimer: 0, stride: 0,
        aiThinkTimer: 0.1, aiTargetX: PITCH.cx, aiTargetY: PITCH.top + 20,
      };
      players = [p10, gk];
      focusedPlayer = p10;
      ball.owner = p10;
      tutorial.shotsBefore = state.stats.shotsYou;
    } else if (step === 5) {
      tutorialStepBadgeEl.textContent = 'STEP 5 / 5 • TACKLE';
      tutorialTextEl.textContent = 'Run into the red opponent or press Space off-ball to Lunge & Tackle!';
      p10.x = PITCH.cx;
      p10.y = PITCH.cy + 100;
      const opp = {
        id: 'ai-2', team: 'ai', role: 'center', num: 8,
        homeX: PITCH.cx, homeY: PITCH.cy - 20,
        x: PITCH.cx, y: PITCH.cy - 20, vx: 0, vy: 0,
        angle: Math.PI / 2, radius: 13, baseSpeed: 42,
        tackleCd: 0, lungeCd: 0, lungeTimer: 0, stride: 0, aiKickCd: 99,
        aiThinkTimer: 0.2, aiTargetX: PITCH.cx, aiTargetY: PITCH.cy + 40,
      };
      players = [p10, opp];
      focusedPlayer = p10;
      ball.owner = opp;
      tutorial.tacklesBefore = state.stats.tacklesYou;
    }
  }

  function updateTutorial(dt) {
    for (const p of players) {
      if (p.tackleCd > 0) p.tackleCd -= dt;
      if (p.lungeCd > 0) p.lungeCd -= dt;
      if (p.lungeTimer > 0) p.lungeTimer -= dt;
    }

    updateFocusedPlayer(dt);

    if (tutorial.step === 4) {
      const gk = players.find((p) => p.role === 'gk');
      if (gk) updateGoalkeeper(gk, dt);
    } else if (tutorial.step === 5) {
      const opp = players.find((p) => p.team === 'ai');
      if (opp && ball.owner === opp) {
        moveToward(opp, PITCH.cx + Math.sin(performance.now() * 0.0015) * 60, PITCH.cy + 10, 40, dt, 8);
      }
    }

    resolvePlayerCollisions();
    updateBall(dt);

    if (tutorial.stepDone) {
      tutorial.doneTimer -= dt;
      if (tutorial.doneTimer <= 0) {
        if (tutorial.step < 5) setupTutorialStep(tutorial.step + 1);
        else finishTutorial(false);
      }
      return;
    }

    if (tutorial.step === 1) {
      tutorial.movedDist += Math.hypot(focusedPlayer.vx, focusedPlayer.vy) * dt;
      if (tutorial.movedDist > 260) {
        tutorial.stepDone = true;
        tutorial.doneTimer = 0.75;
        tutorialTextEl.textContent = 'Nice dribbling! Next: Passing...';
        sfx.save();
      }
    } else if (tutorial.step === 2) {
      const mate = players.find((p) => p.id === 'you-1');
      if (tutorial.passed && mate && ball.owner === mate) {
        tutorial.stepDone = true;
        tutorial.doneTimer = 0.75;
        tutorialTextEl.textContent = 'Great pass! Next: Switching players...';
        sfx.save();
      }
    } else if (tutorial.step === 3) {
      if (tutorial.switched && focusedPlayer && focusedPlayer.id !== tutorial.prevFocusId) {
        tutorial.stepDone = true;
        tutorial.doneTimer = 0.75;
        tutorialTextEl.textContent = 'Switched! Next: Shooting & Scoring...';
        sfx.save();
      }
    } else if (tutorial.step === 4) {
      // If keeper saves or shot misses and stops, give ball back to player to try again
      if (!ball.owner && Math.hypot(ball.vx, ball.vy) < 15 && ball.y > PITCH.top) {
        ball.owner = focusedPlayer;
        ball.pickupCooldown = 0;
      }
    } else if (tutorial.step === 5) {
      if (state.stats.tacklesYou > tutorial.tacklesBefore) {
        tutorial.stepDone = true;
        tutorial.doneTimer = 0.9;
        tutorialTextEl.textContent = 'Clean tackle! You are ready to play!';
        sfx.goal();
      }
    }
  }
  const net = {
    role: 'offline', // 'offline' | 'host' | 'guest'
    peer: null,
    conn: null,
    connected: false,
    roomCode: '',
    p2Input: { mx: 0, my: 0, mouseX: PITCH.cx, mouseY: PITCH.cy, mouseActive: false, mouseFollow: true },
    guestActions: [],
    lastSyncSent: 0,
    lastInputSent: 0,
    snapshot: null,
  };

  function getLocalTeam() {
    return net.role === 'guest' ? 'ai' : 'you';
  }

  function getLocalActivePlayer() {
    return net.role === 'guest' ? p2FocusedPlayer : focusedPlayer;
  }

  function sendNet(payload) {
    if (net.conn && net.conn.open) {
      net.conn.send(payload);
    }
  }

  function updateTeamLabels() {
    const isOnline = net.role !== 'offline';
    if (difficultyPill) difficultyPill.classList.toggle('hidden', isOnline);
    if (net.role === 'host') {
      labelYouEl.textContent = 'P1 (YOU)';
      labelAiEl.textContent = 'P2';
    } else if (net.role === 'guest') {
      labelYouEl.textContent = 'P1';
      labelAiEl.textContent = 'P2 (YOU)';
    } else {
      labelYouEl.textContent = 'YOU';
      labelAiEl.textContent = 'AI';
    }
  }

  function createTeamPlayers() {
    // 3 outfield + 1 GK per team
    // YOU (bottom, attacking UP)
    const you = [
      {
        id: 'you-1', team: 'you', role: 'left', num: 7,
        homeX: PITCH.cx - 175, homeY: PITCH.cy + 85,
        x: PITCH.cx - 175, y: PITCH.cy + 85, vx: 0, vy: 0,
        angle: -Math.PI / 2, radius: 13, baseSpeed: 94,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0,
      },
      {
        id: 'you-2', team: 'you', role: 'center', num: 10,
        homeX: PITCH.cx, homeY: PITCH.cy + 58,
        x: PITCH.cx, y: PITCH.cy + 58, vx: 0, vy: 0,
        angle: -Math.PI / 2, radius: 13, baseSpeed: 98,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0,
      },
      {
        id: 'you-3', team: 'you', role: 'right', num: 9,
        homeX: PITCH.cx + 175, homeY: PITCH.cy + 85,
        x: PITCH.cx + 175, y: PITCH.cy + 85, vx: 0, vy: 0,
        angle: -Math.PI / 2, radius: 13, baseSpeed: 94,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0,
      },
      {
        id: 'you-gk', team: 'you', role: 'gk', num: 1,
        homeX: PITCH.cx, homeY: PITCH.bottom - 20,
        x: PITCH.cx, y: PITCH.bottom - 20, vx: 0, vy: 0,
        angle: -Math.PI / 2, radius: 14, baseSpeed: 88,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0,
      },
    ];

    // AI (top, attacking DOWN)
    const ai = [
      {
        id: 'ai-1', team: 'ai', role: 'left', num: 11,
        homeX: PITCH.cx - 175, homeY: PITCH.cy - 85,
        x: PITCH.cx - 175, y: PITCH.cy - 85, vx: 0, vy: 0,
        angle: Math.PI / 2, radius: 13, baseSpeed: 84,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0, aiKickCd: 0,
        aiThinkTimer: 0.05, aiTargetX: PITCH.cx - 175, aiTargetY: PITCH.cy - 85,
      },
      {
        id: 'ai-2', team: 'ai', role: 'center', num: 8,
        homeX: PITCH.cx, homeY: PITCH.cy - 58,
        x: PITCH.cx, y: PITCH.cy - 58, vx: 0, vy: 0,
        angle: Math.PI / 2, radius: 13, baseSpeed: 84,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0, aiKickCd: 0,
        aiThinkTimer: 0.12, aiTargetX: PITCH.cx, aiTargetY: PITCH.cy - 58,
      },
      {
        id: 'ai-3', team: 'ai', role: 'right', num: 7,
        homeX: PITCH.cx + 175, homeY: PITCH.cy - 85,
        x: PITCH.cx + 175, y: PITCH.cy - 85, vx: 0, vy: 0,
        angle: Math.PI / 2, radius: 13, baseSpeed: 84,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0, aiKickCd: 0,
        aiThinkTimer: 0.18, aiTargetX: PITCH.cx + 175, aiTargetY: PITCH.cy - 85,
      },
      {
        id: 'ai-gk', team: 'ai', role: 'gk', num: 1,
        homeX: PITCH.cx, homeY: PITCH.top + 20,
        x: PITCH.cx, y: PITCH.top + 20, vx: 0, vy: 0,
        angle: Math.PI / 2, radius: 14, baseSpeed: 82,
        tackleCd: 0, lungeTimer: 0, diveTimer: 0, stride: 0, aiKickCd: 0,
        aiThinkTimer: 0.08, aiTargetX: PITCH.cx, aiTargetY: PITCH.top + 20,
      },
    ];

    players = [...you, ...ai];
    focusedPlayer = you[1]; // #10 center
    p2FocusedPlayer = ai[1]; // #8 center
  }

  function resetPositions(kickoffTeam = 'you') {
    let kickoffPlayer = null;
    for (const p of players) {
      p.x = p.homeX;
      p.y = p.homeY;
      p.vx = 0;
      p.vy = 0;
      p.tackleCd = 0;
      p.lungeTimer = 0;
      p.diveTimer = 0;
      p.angle = p.team === 'you' ? -Math.PI / 2 : Math.PI / 2;
      if (p.team === 'ai') {
        p.aiTargetX = p.x;
        p.aiTargetY = p.y;
        p.aiThinkTimer = 0.2;
      }
      if (p.role === 'center' && p.team === kickoffTeam) {
        p.x = PITCH.cx;
        p.y = PITCH.cy + (kickoffTeam === 'you' ? 12 : -12);
        kickoffPlayer = p;
        if (p.team === 'ai') p.aiKickCd = 0.55;
      } else if (p.role === 'center') {
        // Push the scoring team's center player back outside the center circle
        p.y = PITCH.cy + (p.team === 'you' ? 78 : -78);
      }
    }
    ball.x = PITCH.cx;
    ball.y = PITCH.cy;
    ball.vx = 0;
    ball.vy = 0;
    ball.owner = kickoffPlayer;
    ball.lastTouchTeam = kickoffTeam;
    ball.pickupCooldown = 0.25;
    ball.trail = [];
    focusedPlayer = players.find((p) => p.team === 'you' && p.role === 'center');
    p2FocusedPlayer = players.find((p) => p.team === 'ai' && p.role === 'center');
  }

  function beginSetPiece(team, kind, spotX, spotY) {
    const teamOutfield = players.filter((p) => p.team === team && p.role !== 'gk');
    let taker = teamOutfield.find((p) => p.role === 'center') || teamOutfield[0];
    if (kind === 'freekick') {
      teamOutfield.sort((a, b) => dist(a.x, a.y, spotX, spotY) - dist(b.x, b.y, spotX, spotY));
      taker = teamOutfield[0] || taker;
    }
    if (!taker) return;

    taker.x = clamp(spotX, PITCH.left + 26, PITCH.right - 26);
    taker.y = clamp(spotY, PITCH.top + 46, PITCH.bottom - 46);
    taker.vx = 0;
    taker.vy = 0;
    taker.angle = team === 'you' ? -Math.PI / 2 : Math.PI / 2;

    // Keep opponents at respectful set-piece distance (>= 85px)
    for (const p of players) {
      if (p === taker) continue;
      p.vx = 0;
      p.vy = 0;
      if (p.team !== team && p.role !== 'gk') {
        const d = dist(p.x, p.y, taker.x, taker.y);
        if (d < 85) {
          const pushDir = team === 'you' ? -1 : 1;
          p.y = clamp(taker.y + pushDir * 88, PITCH.top + 42, PITCH.bottom - 42);
        }
      }
    }

    ball.owner = taker;
    ball.lastTouchTeam = team;
    ball.vx = 0;
    ball.vy = 0;
    ball.x = taker.x + Math.cos(taker.angle) * (taker.radius + ball.radius + 1);
    ball.y = taker.y + Math.sin(taker.angle) * (taker.radius + ball.radius + 1);

    if (team === 'you') focusedPlayer = taker;
    else if (net.role === 'host') p2FocusedPlayer = taker;

    state.setPiece = { team, kind, taker, aiDelay: 0.65 };
    state.mode = 'setpiece';
    updateHud();
  }

  function startNewMatch() {
    if (net.role === 'guest') return; // Host controls match start/reset
    state.scoreYou = 0;
    state.scoreAi = 0;
    state.timeLeft = MATCH_DURATION;
    state.stats = { shotsYou: 0, shotsAi: 0, savesYou: 0, savesAi: 0, tacklesYou: 0 };
    createTeamPlayers();
    resetPositions('you');
    beginSetPiece('you', 'kickoff', PITCH.cx, PITCH.cy + 10);
    overlayEl.classList.add('hidden');
    updateTeamLabels();
    updateHud();
    sfx.whistle();
    track('match_start', { mode: net.role === 'offline' ? 'solo' : 'online_host', difficulty: state.difficulty });
    if (net.role === 'host') {
      sendNet({ type: 'sfx', name: 'whistle' });
      broadcastState();
    }
  }

  function updateHud() {
    scoreYouEl.textContent = String(state.scoreYou);
    scoreAiEl.textContent = String(state.scoreAi);
    const secs = Math.max(0, Math.ceil(state.timeLeft));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    clockEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    matchStateEl.textContent =
      state.mode === 'playing' ? 'LIVE' :
      state.mode === 'setpiece' ? (state.setPiece?.kind === 'freekick' ? 'FREE KICK' : 'KICKOFF') :
      state.mode === 'goal' ? 'GOAL!' :
      state.mode === 'offside' ? 'OFFSIDE!' :
      state.mode === 'tutorial' ? 'TUTORIAL' :
      state.mode === 'fulltime' ? 'FULL TIME' : 'READY';
  }

  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function switchFocusToNearest(team = 'you') {
    const current = team === 'you' ? focusedPlayer : p2FocusedPlayer;
    const outfield = players.filter((p) => p.team === team && p.role !== 'gk');
    outfield.sort((a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y));
    const next = outfield[0] !== current ? outfield[0] : (outfield[1] || outfield[0]);
    if (team === 'you') {
      focusedPlayer = next;
      if (state.mode === 'tutorial' && tutorial.step === 3) tutorial.switched = true;
    } else {
      p2FocusedPlayer = next;
    }
  }

  function getSecondLastDefenderY(attackingTeam) {
    const opps = players.filter((p) => p.team !== attackingTeam);
    if (opps.length === 0) return attackingTeam === 'you' ? PITCH.top : PITCH.bottom;
    opps.sort((a, b) => (attackingTeam === 'you' ? a.y - b.y : b.y - a.y));
    return (opps[1] || opps[0]).y;
  }

  function markOffsideTeammates(kicker) {
    for (const p of players) p.offsideFlag = false;
    if (state.mode !== 'playing') return;
    const lineY = getSecondLastDefenderY(kicker.team);
    for (const m of players) {
      if (m.team !== kicker.team || m === kicker || m.role === 'gk') continue;
      if (kicker.team === 'you') {
        if (m.y < PITCH.cy && m.y < kicker.y && m.y < lineY - 4) m.offsideFlag = true;
      } else {
        if (m.y > PITCH.cy && m.y > kicker.y && m.y > lineY + 4) m.offsideFlag = true;
      }
    }
  }

  function kickBall(player, dirX, dirY, isShot) {
    if (state.mode === 'setpiece') {
      state.setPiece = null;
      state.mode = 'playing';
    }
    markOffsideTeammates(player);
    const len = Math.hypot(dirX, dirY) || 1;
    let nx = dirX / len;
    let ny = dirY / len;

    if (!isShot) {
      if (state.mode === 'tutorial' && tutorial.step === 2 && player.team === 'you') {
        tutorial.passed = true;
      }
      // Mild smart-assist toward an open teammate in a +-34 deg cone
      const teammates = players.filter((p) => p.team === player.team && p !== player && p.role !== 'gk');
      let bestMate = null;
      let bestScore = Infinity;
      for (const mate of teammates) {
        const dx = mate.x - player.x;
        const dy = mate.y - player.y;
        const d = Math.hypot(dx, dy);
        if (d < 15) continue;
        const dot = (dx / d) * nx + (dy / d) * ny;
        if (dot > 0.82) {
          const score = d * (1.2 - dot);
          if (score < bestScore) {
            bestScore = score;
            bestMate = mate;
          }
        }
      }
      if (bestMate) {
        const leadX = bestMate.x + bestMate.vx * 0.16 - player.x;
        const leadY = bestMate.y + bestMate.vy * 0.16 - player.y;
        const ld = Math.hypot(leadX, leadY) || 1;
        nx = nx * 0.3 + (leadX / ld) * 0.7;
        ny = ny * 0.3 + (leadY / ld) * 0.7;
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl;
        ny /= nl;
      }
    } else {
      // Shooting: inherit a touch of player's lateral velocity + realistic variance
      const spread = (Math.random() - 0.5) * 0.14;
      const cos = Math.cos(spread);
      const sin = Math.sin(spread);
      const rx = nx * cos - ny * sin;
      const ry = nx * sin + ny * cos;
      nx = rx + (player.vx / 1400);
      ny = ry + (player.vy / 1400);
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl;
      ny /= nl;

      if (player.team === 'you') state.stats.shotsYou++;
      else state.stats.shotsAi++;
    }

    const speed = isShot ? 560 : 240;
    ball.owner = null;
    ball.pickupCooldown = 0.22;
    ball.lastTouchTeam = player.team;
    ball.x = player.x + nx * (player.radius + ball.radius + 3);
    ball.y = player.y + ny * (player.radius + ball.radius + 3);
    ball.vx = nx * speed;
    ball.vy = ny * speed;
    player.angle = Math.atan2(ny, nx);
    player.tackleCd = 0.28;
    sfx.kick(isShot);
    if (net.role === 'host') sendNet({ type: 'sfx', name: isShot ? 'kickPower' : 'kick' });
  }

  function triggerArrowAction(dirX, dirY, isShot) {
    if (!isInteractiveMode()) return;
    if (net.role === 'guest') {
      sendNet({ type: 'action', kind: isShot ? 'shoot' : 'pass', dirX, dirY });
      return;
    }
    // Check if focused player owns the ball or is close enough to one-touch it
    const canKick =
      ball.owner === focusedPlayer ||
      (!ball.owner && dist(focusedPlayer.x, focusedPlayer.y, ball.x, ball.y) <= focusedPlayer.radius + ball.radius + 16);

    if (canKick) {
      kickBall(focusedPlayer, dirX, dirY, isShot);
    }
  }

  function getArrowVector() {
    let dx = 0;
    let dy = 0;
    if (keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('ArrowRight')) dx += 1;
    if (keys.has('ArrowUp')) dy -= 1;
    if (keys.has('ArrowDown')) dy += 1;
    return { dx, dy };
  }

  // Keyboard listeners
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (!e.repeat && isInteractiveMode()) {
        if (net.role === 'guest') sendNet({ type: 'action', kind: 'switch' });
        else switchFocusToNearest('you');
      }
      return;
    }

    if (e.code === 'Space' && !e.repeat && isInteractiveMode()) {
      const localP = getLocalActivePlayer();
      if (!localP) return;
      const canShoot =
        ball.owner === localP ||
        (!ball.owner && dist(localP.x, localP.y, ball.x, ball.y) <= localP.radius + ball.radius + 18);

      if (canShoot) {
        let aimX = Math.cos(localP.angle);
        let aimY = Math.sin(localP.angle);
        if (state.mouseFollow && mouse.active && !keys.has('KeyW') && !keys.has('KeyA') && !keys.has('KeyS') && !keys.has('KeyD')) {
          aimX = mouse.x - localP.x;
          aimY = mouse.y - localP.y;
        }
        if (net.role === 'guest') {
          sendNet({ type: 'action', kind: 'shoot', dirX: aimX, dirY: aimY });
        } else {
          kickBall(localP, aimX, aimY, true);
        }
      } else if (net.role === 'guest') {
        sendNet({ type: 'action', kind: 'lunge' });
      } else if ((localP.lungeCd || 0) <= 0) {
        localP.lungeTimer = 0.22;
        localP.lungeCd = 0.65;
      }
      return;
    }

    const isArrow = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code);
    if (isArrow && !e.repeat && isInteractiveMode()) {
      keys.add(e.code);
      const { dx, dy } = getArrowVector();
      const dirX = dx || (e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowRight' ? 1 : 0);
      const dirY = dy || (e.code === 'ArrowUp' ? -1 : e.code === 'ArrowDown' ? 1 : 0);

      if (pendingArrow && pendingArrow.key === e.code) {
        clearTimeout(pendingArrow.timerId);
        pendingArrow = null;
        triggerArrowAction(dirX, dirY, true); // Double-tap = Power Shot!
      } else {
        if (pendingArrow) {
          clearTimeout(pendingArrow.timerId);
          triggerArrowAction(pendingArrow.dirX, pendingArrow.dirY, false);
        }
        const capturedX = dirX;
        const capturedY = dirY;
        const timerId = setTimeout(() => {
          pendingArrow = null;
          triggerArrowAction(capturedX, capturedY, false); // Single-tap = Pass!
        }, DOUBLE_TAP_WINDOW_MS);
        pendingArrow = { key: e.code, dirX: capturedX, dirY: capturedY, timerId };
      }
      return;
    }

    keys.add(e.code);
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Global mouse tracking so moving outside the canvas clamps to pitch bounds instead of stopping the player
  window.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const rawX = ((e.clientX - rect.left) / rect.width) * W;
    const rawY = ((e.clientY - rect.top) / rect.height) * H;
    mouse.x = clamp(rawX, PITCH.left + 8, PITCH.right - 8);
    mouse.y = clamp(rawY, PITCH.top + 8, PITCH.bottom - 8);
    mouse.active = true;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('mousedown', (e) => {
    if (!isInteractiveMode()) return;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * W;
    const cy = ((e.clientY - rect.top) / rect.height) * H;
    const localP = getLocalActivePlayer();
    const localTeam = getLocalTeam();

    const localHasBall =
      localP &&
      (ball.owner === localP ||
        (!ball.owner && dist(localP.x, localP.y, ball.x, ball.y) <= localP.radius + ball.radius + 18));

    if (e.button === 2) {
      if (localHasBall) {
        if (net.role === 'guest') sendNet({ type: 'action', kind: 'shoot', dirX: cx - localP.x, dirY: cy - localP.y });
        else kickBall(localP, cx - localP.x, cy - localP.y, true);
      } else if (net.role === 'guest') {
        sendNet({ type: 'action', kind: 'lunge' });
      } else if (localP && (localP.lungeCd || 0) <= 0) {
        localP.lungeTimer = 0.22;
        localP.lungeCd = 0.65;
      }
      return;
    }

    if (e.button === 0) {
      if (localHasBall) {
        if (net.role === 'guest') sendNet({ type: 'action', kind: 'pass', dirX: cx - localP.x, dirY: cy - localP.y });
        else kickBall(localP, cx - localP.x, cy - localP.y, false);
        return;
      }

      if (net.role === 'guest') {
        sendNet({ type: 'action', kind: 'clickSwitch', x: cx, y: cy });
        return;
      }

      const teammates = players.filter((p) => p.team === localTeam && p.role !== 'gk');
      let clicked = null;
      let bestD = 36;
      for (const p of teammates) {
        const d = dist(cx, cy, p.x, p.y);
        if (d < bestD) {
          bestD = d;
          clicked = p;
        }
      }
      if (clicked) {
        focusedPlayer = clicked;
        if (state.mode === 'tutorial' && tutorial.step === 3) tutorial.switched = true;
      }
    }
  });

  // UI buttons
  startBtn.addEventListener('click', startNewMatch);
  resetBtn.addEventListener('click', startNewMatch);

  difficultySelect.addEventListener('change', (e) => {
    state.difficulty = e.target.value;
  });

  mouseToggleBtn.addEventListener('click', () => {
    state.mouseFollow = !state.mouseFollow;
    mouseToggleBtn.textContent = `Mouse Follow: ${state.mouseFollow ? 'ON' : 'OFF'}`;
    mouseToggleBtn.classList.toggle('active', state.mouseFollow);
  });

  soundToggleBtn.addEventListener('click', () => {
    sfx.enabled = !sfx.enabled;
    soundToggleBtn.textContent = `Sound: ${sfx.enabled ? 'ON' : 'OFF'}`;
    soundToggleBtn.classList.toggle('active', sfx.enabled);
  });

  function setControlsOpen(open) {
    controlsDrawer.classList.toggle('collapsed', !open);
    controlsDrawer.setAttribute('aria-hidden', String(!open));
    controlsToggleBtn.classList.toggle('active', open);
  }

  controlsToggleBtn.addEventListener('click', () => {
    const isCollapsed = controlsDrawer.classList.contains('collapsed');
    setControlsOpen(isCollapsed);
  });

  controlsCloseBtn.addEventListener('click', () => setControlsOpen(false));

  // AI & Player Movement
  function moveToward(p, tx, ty, speed, dt, deadzone = 4) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d < deadzone) {
      p.vx *= 0.7;
      p.vy *= 0.7;
      return;
    }
    const nx = dx / d;
    const ny = dy / d;
    const dribbleMult = ball.owner === p ? 0.91 : 1.0;
    const lungeMult = p.lungeTimer > 0 ? 1.55 : 1.0;
    const s = speed * dribbleMult * lungeMult;
    p.vx = nx * s;
    p.vy = ny * s;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.angle = Math.atan2(ny, nx);
    p.stride += Math.hypot(p.vx, p.vy) * dt * 0.11;
  }

  function updateFocusedPlayer(dt) {
    const p = focusedPlayer;
    if (!p) return;

    let mx = 0;
    let my = 0;
    if (keys.has('KeyA')) mx -= 1;
    if (keys.has('KeyD')) mx += 1;
    if (keys.has('KeyW')) my -= 1;
    if (keys.has('KeyS')) my += 1;

    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      const nx = mx / len;
      const ny = my / len;
      const dribbleMult = ball.owner === p ? 0.91 : 1.0;
      const lungeMult = p.lungeTimer > 0 ? 1.55 : 1.0;
      const speed = p.baseSpeed * dribbleMult * lungeMult;
      p.vx = nx * speed;
      p.vy = ny * speed;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle = Math.atan2(ny, nx);
      p.stride += speed * dt * 0.11;
    } else if (state.mouseFollow && mouse.active) {
      moveToward(p, mouse.x, mouse.y, p.baseSpeed, dt, 10);
    } else if (p.lungeTimer > 0) {
      const speed = p.baseSpeed * 1.5;
      p.vx = Math.cos(p.angle) * speed;
      p.vy = Math.sin(p.angle) * speed;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.stride += speed * dt * 0.11;
    } else {
      p.vx *= 0.72;
      p.vy *= 0.72;
    }
  }

  function updateYouTeammates(dt) {
    const mates = players.filter((p) => p.team === 'you' && p.role !== 'gk' && p !== focusedPlayer);
    const weHaveBall = ball.owner && ball.owner.team === 'you';
    const closestMateToBall = [...mates].sort(
      (a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y)
    )[0];

    for (const p of mates) {
      // Calmer positional support so teammates don't all rush the ball
      let tx = p.homeX;
      let ty = p.homeY;

      if (weHaveBall) {
        // Hold wide/forward passing lanes ahead of the ball carrier
        const laneX = p.role === 'left' ? PITCH.cx - 175 : p.role === 'right' ? PITCH.cx + 175 : PITCH.cx;
        tx = clamp(p.homeX * 0.45 + laneX * 0.55, PITCH.left + 34, PITCH.right - 34);
        ty = clamp(ball.y - 110, PITCH.top + 60, PITCH.bottom - 105);
      } else if (!ball.owner && p === closestMateToBall && dist(p.x, p.y, ball.x, ball.y) < dist(focusedPlayer.x, focusedPlayer.y, ball.x, ball.y)) {
        // Only the closest teammate jogs toward a loose ball if closer than you
        tx = ball.x;
        ty = ball.y;
      } else {
        // Hold defensive/midfield shape
        tx = p.homeX * 0.68 + ball.x * 0.32;
        ty = clamp(p.homeY * 0.45 + (ball.y + 95) * 0.55, PITCH.top + 95, PITCH.bottom - 55);
      }

      moveToward(p, tx, ty, p.baseSpeed * 0.68, dt, 20);
    }
  }

  function updateGoalkeeper(gk, dt) {
    const cfg = DIFFICULTY[state.difficulty];
    const isTop = gk.team === 'ai';
    const baseLineY = isTop ? PITCH.top + 20 : PITCH.bottom - 20;
    const minX = GOAL_LEFT + 12;
    const maxX = GOAL_RIGHT - 12;

    const headingTowardGoal = isTop ? ball.vy < -60 : ball.vy > 60;
    let desiredX = clamp(ball.x, minX, maxX);
    if (headingTowardGoal) {
      const timeToLine = (baseLineY - ball.y) / ball.vy;
      if (timeToLine > 0 && timeToLine < 1.1) {
        desiredX = clamp(ball.x + ball.vx * timeToLine * 0.85, minX, maxX);
      }
    }
    const desiredY = isTop
      ? clamp(ball.y * 0.12 + baseLineY * 0.88, PITCH.top + 14, PITCH.top + 42)
      : clamp(ball.y * 0.12 + baseLineY * 0.88, PITCH.bottom - 42, PITCH.bottom - 14);

    if (gk.team === 'ai') {
      gk.aiThinkTimer -= dt;
      if (gk.aiThinkTimer <= 0) {
        gk.aiTargetX = desiredX;
        gk.aiTargetY = desiredY;
        gk.aiThinkTimer = cfg.gkThinkDelay;
      }
      const speed = headingTowardGoal ? cfg.gkDive : cfg.gkSpeed;
      moveToward(gk, gk.aiTargetX, gk.aiTargetY, speed, dt, 6);
    } else {
      moveToward(gk, desiredX, desiredY, 85, dt, 6);
    }
    gk.angle = isTop ? Math.PI / 2 : -Math.PI / 2;

    // If GK somehow owns ball, immediately clear/pass to an open teammate
    if (ball.owner === gk) {
      const mates = players.filter((p) => p.team === gk.team && p.role !== 'gk');
      const target = mates[Math.floor(Math.random() * mates.length)];
      if (target) {
        kickBall(gk, target.x - gk.x, target.y - gk.y, false);
      } else {
        kickBall(gk, 0, isTop ? 1 : -1, false);
      }
    }
  }

  function updateAiOutfield(dt) {
    const cfg = DIFFICULTY[state.difficulty];
    const aiOutfield = players.filter((p) => p.team === 'ai' && p.role !== 'gk');
    const aiHasBall = ball.owner && ball.owner.team === 'ai';

    // Pick closest AI to ball as primary presser / carrier
    const sorted = [...aiOutfield].sort(
      (a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y)
    );
    const primary = sorted[0];

    for (const p of aiOutfield) {
      if (p.aiKickCd > 0) p.aiKickCd -= dt;
      p.aiThinkTimer -= dt;

      if (ball.owner === p) {
        // AI carries ball toward YOU's goal (bottom), updating target on think ticks
        if (p.aiThinkTimer <= 0) {
          p.aiTargetX = PITCH.cx + Math.sin(performance.now() * 0.002 + p.num) * 45;
          p.aiTargetY = PITCH.bottom - 52;
          p.aiThinkTimer = cfg.thinkDelay * (0.85 + Math.random() * 0.3);
        }
        moveToward(p, p.aiTargetX, p.aiTargetY, cfg.aiSpeed * 0.92, dt, 10);

        if (p.aiKickCd <= 0) {
          const distToGoal = dist(p.x, p.y, PITCH.cx, PITCH.bottom);
          const nearestDef = players
            .filter((d) => d.team === 'you')
            .reduce((min, d) => Math.min(min, dist(p.x, p.y, d.x, d.y)), Infinity);

          // Shoot if in range
          if (distToGoal < 235 && Math.random() < 0.045 * cfg.aiReact) {
            const aimX = PITCH.cx + (Math.random() - 0.5) * (GOAL_WIDTH - 24) - p.x;
            const aimY = PITCH.bottom - p.y;
            kickBall(p, aimX, aimY, true);
            p.aiKickCd = 1.0;
          } else if (nearestDef < 46 && Math.random() < 0.09 * cfg.aiPassAcc) {
            // Pass under pressure to a forward-positioned teammate
            const mates = aiOutfield.filter((m) => m !== p);
            mates.sort((a, b) => b.y - a.y);
            const target = mates[0];
            if (target) {
              kickBall(p, target.x - p.x, target.y - p.y, false);
              p.aiKickCd = 0.85;
            }
          }
        }
      } else {
        // Re-evaluate tactical target only on natural human-like think ticks
        if (p.aiThinkTimer <= 0) {
          if (p === primary && !aiHasBall) {
            // Single primary presser closes down the ball
            p.aiTargetX = ball.x;
            p.aiTargetY = ball.y;
          } else if (aiHasBall) {
            // Support teammates hold attacking lanes
            const laneX = p.role === 'left' ? PITCH.cx - 175 : p.role === 'right' ? PITCH.cx + 175 : PITCH.cx;
            p.aiTargetX = p.homeX * 0.4 + laneX * 0.6;
            p.aiTargetY = clamp(ball.y + 100, PITCH.top + 85, PITCH.bottom - 70);
          } else {
            // Non-primary defenders hold zonal shape instead of swarming
            p.aiTargetX = p.homeX * 0.68 + ball.x * 0.32;
            p.aiTargetY = clamp(p.homeY * 0.45 + (ball.y - 95) * 0.55, PITCH.top + 55, PITCH.bottom - 115);
          }
          p.aiThinkTimer = cfg.thinkDelay * (0.85 + Math.random() * 0.3);
        }

        const isPresser = p === primary && !aiHasBall;
        const moveSpeed = isPresser ? cfg.aiSpeed * 0.92 : cfg.aiSpeed * 0.72;
        const stopDist = isPresser ? 6 : 22;
        moveToward(p, p.aiTargetX, p.aiTargetY, moveSpeed, dt, stopDist);
      }
    }
  }

  function resolvePlayerCollisions() {
    for (let i = 0; i < players.length; i++) {
      const a = players[i];
      // Pitch bounds for players
      a.x = clamp(a.x, PITCH.left + a.radius, PITCH.right - a.radius);
      a.y = clamp(a.y, PITCH.top + a.radius, PITCH.bottom - a.radius);

      for (let j = i + 1; j < players.length; j++) {
        const b = players[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minDist = a.radius + b.radius;
        if (d > 0 && d < minDist) {
          const overlap = (minDist - d) * 0.5;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          // Tackle check if one owns the ball and they are on opposing teams
          if (a.team !== b.team) {
            if (ball.owner === a && (b.tackleCd <= 0 || b.lungeTimer > 0)) {
              stealBall(b, a);
            } else if (ball.owner === b && (a.tackleCd <= 0 || a.lungeTimer > 0)) {
              stealBall(a, b);
            }
          }
        }
      }

      // Direct ball-reach tackle check (so lunging or tackling the ball from the front works cleanly)
      if (ball.owner && ball.owner.team !== a.team && (a.tackleCd <= 0 || a.lungeTimer > 0)) {
        const reach = a.radius + ball.radius + (a.lungeTimer > 0 ? 12 : 4);
        if (dist(a.x, a.y, ball.x, ball.y) <= reach) {
          stealBall(a, ball.owner);
        }
      }
    }
  }

  function stealBall(tackler, victim) {
    const cfg = DIFFICULTY[state.difficulty];
    if (net.role === 'offline' && tackler.team === 'ai' && Math.random() > cfg.tackleRate) return;
    ball.owner = tackler;
    ball.lastTouchTeam = tackler.team;
    victim.tackleCd = 1.0;
    tackler.tackleCd = 0.75;
    if (tackler.team === 'you') {
      state.stats.tacklesYou++;
      if (tackler.role !== 'gk') focusedPlayer = tackler;
    } else if (net.role === 'host' && tackler.team === 'ai' && tackler.role !== 'gk') {
      p2FocusedPlayer = tackler;
    }
    sfx.kick(false);
    if (net.role === 'host') sendNet({ type: 'sfx', name: 'kick' });
  }

  function updateBall(dt) {
    if (ball.pickupCooldown > 0) ball.pickupCooldown -= dt;

    if (ball.owner) {
      const o = ball.owner;
      ball.x = o.x + Math.cos(o.angle) * (o.radius + ball.radius + 1);
      ball.y = o.y + Math.sin(o.angle) * (o.radius + ball.radius + 1);
      ball.vx = o.vx;
      ball.vy = o.vy;
      ball.trail.length = 0;
      return;
    }

    // Loose ball physics
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 9) ball.trail.shift();

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    const friction = Math.pow(0.24, dt);
    ball.vx *= friction;
    ball.vy *= friction;
    if (Math.hypot(ball.vx, ball.vy) < 8) {
      ball.vx = 0;
      ball.vy = 0;
    }

    // Side walls
    if (ball.x - ball.radius < PITCH.left) {
      ball.x = PITCH.left + ball.radius;
      ball.vx = Math.abs(ball.vx) * 0.78;
    } else if (ball.x + ball.radius > PITCH.right) {
      ball.x = PITCH.right - ball.radius;
      ball.vx = -Math.abs(ball.vx) * 0.78;
    }

    // Goalpost circular collisions (4 posts)
    const posts = [
      { x: GOAL_LEFT, y: PITCH.top },
      { x: GOAL_RIGHT, y: PITCH.top },
      { x: GOAL_LEFT, y: PITCH.bottom },
      { x: GOAL_RIGHT, y: PITCH.bottom },
    ];
    for (const post of posts) {
      const dx = ball.x - post.x;
      const dy = ball.y - post.y;
      const d = Math.hypot(dx, dy);
      const minD = ball.radius + POST_RADIUS;
      if (d > 0 && d < minD) {
        const nx = dx / d;
        const ny = dy / d;
        ball.x = post.x + nx * minD;
        ball.y = post.y + ny * minD;
        const dot = ball.vx * nx + ball.vy * ny;
        ball.vx = (ball.vx - 2 * dot * nx) * 0.82;
        ball.vy = (ball.vy - 2 * dot * ny) * 0.82;
        sfx.post();
      }
    }

    // Top & Bottom endlines / Goal detection
    const inGoalX = ball.x > GOAL_LEFT + 3 && ball.x < GOAL_RIGHT - 3;

    if (ball.y - ball.radius < PITCH.top) {
      if (inGoalX) {
        if (ball.y < PITCH.top - 4) {
          scoreGoal('you');
          return;
        }
      } else {
        ball.y = PITCH.top + ball.radius;
        ball.vy = Math.abs(ball.vy) * 0.78;
      }
    } else if (ball.y + ball.radius > PITCH.bottom) {
      if (inGoalX) {
        if (ball.y > PITCH.bottom + 4) {
          scoreGoal('ai');
          return;
        }
      } else {
        ball.y = PITCH.bottom - ball.radius;
        ball.vy = -Math.abs(ball.vy) * 0.78;
      }
    }

    // Check player pickup / GK save
    if (ball.pickupCooldown <= 0) {
      const ballSpeed = Math.hypot(ball.vx, ball.vy);
      for (const p of players) {
        const reach = p.radius + ball.radius + (p.role === 'gk' ? 5 : 2);
        if (dist(p.x, p.y, ball.x, ball.y) <= reach) {
          if (p.role === 'gk' && ballSpeed > 210) {
            // Keeper parry/save!
            const parryDirY = p.team === 'ai' ? 1 : -1;
            const parryDirX = (ball.x - p.x) * 0.08 + (Math.random() - 0.5) * 0.7;
            const len = Math.hypot(parryDirX, parryDirY);
            ball.vx = (parryDirX / len) * 200;
            ball.vy = (parryDirY / len) * 200;
            ball.pickupCooldown = 0.22;
            if (p.team === 'you') state.stats.savesYou++;
            else state.stats.savesAi++;
            sfx.save();
            return;
          }
          if (p.offsideFlag) {
            for (const pl of players) pl.offsideFlag = false;
            callOffside(p);
            return;
          }
          for (const pl of players) pl.offsideFlag = false;
          ball.owner = p;
          ball.lastTouchTeam = p.team;
          if (p.team === 'you' && p.role !== 'gk') {
            focusedPlayer = p;
          } else if (net.role === 'host' && p.team === 'ai' && p.role !== 'gk') {
            p2FocusedPlayer = p;
          }
          return;
        }
      }
    }
  }

  function callOffside(offender) {
    if (state.mode !== 'playing') return;
    const defTeam = offender.team === 'you' ? 'ai' : 'you';
    state.lastScorer = offender.team; // reuse field to track defending free-kick team
    state.bannerText = 'OFFSIDE!';
    state.bannerSub =
      defTeam === 'you'
        ? `Free kick to ${net.role === 'host' ? 'P1' : 'YOU'}`
        : `Free kick to ${net.role === 'host' ? 'P2' : 'AI'}`;
    state.mode = 'offside';
    state.goalTimer = 1.45;
    ball.owner = null;
    ball.vx = 0;
    ball.vy = 0;
    sfx.whistle();
    updateHud();
    if (net.role === 'host') {
      sendNet({ type: 'sfx', name: 'whistle' });
      broadcastState();
    }
  }

  function scoreGoal(scoringTeam) {
    if (state.mode === 'tutorial' && tutorial.step === 4 && scoringTeam === 'you' && !tutorial.stepDone) {
      tutorial.stepDone = true;
      tutorial.doneTimer = 1.0;
      tutorialTextEl.textContent = 'GOAL! Clinical finish! Final step: Tackling...';
      sfx.goal();
      return;
    }
    if (state.mode === 'menu') {
      resetPositions(scoringTeam === 'you' ? 'ai' : 'you');
      return;
    }
    if (state.mode !== 'playing') return;
    if (scoringTeam === 'you') {
      state.scoreYou++;
      state.bannerText = net.role === 'host' ? 'P1 SCORES!' : 'GOAL FOR YOU!';
      state.bannerSub = net.role === 'host' ? 'Loser kicks off!' : 'Clinical finish!';
    } else {
      state.scoreAi++;
      state.bannerText = net.role === 'host' ? 'P2 SCORES!' : 'AI SCORES!';
      state.bannerSub = net.role === 'host' ? 'Loser kicks off!' : 'Keep pressing!';
    }
    state.lastScorer = scoringTeam;
    state.mode = 'goal';
    state.goalTimer = 1.9;
    sfx.goal();
    updateHud();
    if (net.role === 'host') {
      sendNet({ type: 'sfx', name: 'goal' });
      broadcastState();
    }
  }

  function finishMatch() {
    state.mode = 'fulltime';
    updateHud();
    let title = 'Full Time — Draw!';
    if (net.role === 'host') {
      if (state.scoreYou > state.scoreAi) title = 'P1 Wins!';
      else if (state.scoreAi > state.scoreYou) title = 'P2 Wins!';
    } else {
      if (state.scoreYou > state.scoreAi) title = 'You Win!';
      else if (state.scoreAi > state.scoreYou) title = 'AI Wins!';
    }

    overlayTitleEl.textContent = title;
    overlaySubtitleEl.textContent =
      net.role === 'host'
        ? `Final Score: P1 ${state.scoreYou} – ${state.scoreAi} P2`
        : `Final Score: YOU ${state.scoreYou} – ${state.scoreAi} AI`;
    overlayStatsEl.innerHTML = `
      Shots: <strong>${state.stats.shotsYou}</strong> vs <strong>${state.stats.shotsAi}</strong><br/>
      Keeper Saves: <strong>${state.stats.savesYou}</strong> vs <strong>${state.stats.savesAi}</strong><br/>
      ${net.role === 'offline' ? `Your Tackles: <strong>${state.stats.tacklesYou}</strong>` : ''}
    `;
    overlayStatsEl.classList.remove('hidden');
    startBtn.textContent = net.role === 'host' ? 'Rematch' : 'Play Again';
    overlayEl.classList.remove('hidden');
    sfx.whistle();
    track('match_complete', { mode: net.role === 'offline' ? 'solo' : 'online_host', score_you: state.scoreYou, score_opp: state.scoreAi });
    if (net.role === 'host') {
      sendNet({ type: 'sfx', name: 'whistle' });
      broadcastState();
    }
  }

  // Online Multiplayer Sync Helpers
  function broadcastState() {
    if (net.role !== 'host' || !net.connected) return;
    sendNet({
      type: 'state',
      mode: state.mode,
      scoreYou: state.scoreYou,
      scoreAi: state.scoreAi,
      timeLeft: state.timeLeft,
      lastScorer: state.lastScorer,
      bannerText: state.bannerText,
      bannerSub: state.bannerSub,
      focusedId: focusedPlayer ? focusedPlayer.id : null,
      p2FocusedId: p2FocusedPlayer ? p2FocusedPlayer.id : null,
      setPiece: state.setPiece ? { team: state.setPiece.team, kind: state.setPiece.kind, takerId: state.setPiece.taker?.id } : null,
      ball: { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy, ownerId: ball.owner ? ball.owner.id : null },
      players: players.map((p) => ({
        id: p.id, x: p.x, y: p.y, vx: p.vx, vy: p.vy, angle: p.angle, stride: p.stride,
      })),
    });
  }

  function applySnapshot(snap) {
    net.snapshot = snap;
    const prevMode = state.mode;
    state.mode = snap.mode;
    state.scoreYou = snap.scoreYou;
    state.scoreAi = snap.scoreAi;
    state.timeLeft = snap.timeLeft;
    state.lastScorer = snap.lastScorer;
    state.bannerText = snap.bannerText;
    state.bannerSub = snap.bannerSub;

    if (snap.focusedId) focusedPlayer = players.find((p) => p.id === snap.focusedId) || focusedPlayer;
    if (snap.p2FocusedId) p2FocusedPlayer = players.find((p) => p.id === snap.p2FocusedId) || p2FocusedPlayer;
    state.setPiece = snap.setPiece
      ? { team: snap.setPiece.team, kind: snap.setPiece.kind, taker: players.find((p) => p.id === snap.setPiece.takerId) || null }
      : null;

    if (state.mode === 'playing' || state.mode === 'goal' || state.mode === 'offside' || state.mode === 'setpiece') {
      overlayEl.classList.add('hidden');
    } else if (state.mode === 'fulltime' && prevMode !== 'fulltime') {
      let title = 'Full Time — Draw!';
      if (state.scoreAi > state.scoreYou) title = 'You Win!';
      else if (state.scoreYou > state.scoreAi) title = 'P1 Wins!';
      overlayTitleEl.textContent = title;
      overlaySubtitleEl.textContent = `Final Score: P1 ${state.scoreYou} – ${state.scoreAi} P2`;
      overlayStatsEl.classList.add('hidden');
      startBtn.classList.add('hidden');
      overlayEl.classList.remove('hidden');
    }
    updateHud();
  }

  function updateRemotePlayer(dt) {
    const p = p2FocusedPlayer;
    if (!p) return;
    const inp = net.p2Input;
    if (inp.mx !== 0 || inp.my !== 0) {
      const len = Math.hypot(inp.mx, inp.my);
      const nx = inp.mx / len;
      const ny = inp.my / len;
      const dribbleMult = ball.owner === p ? 0.91 : 1.0;
      const lungeMult = p.lungeTimer > 0 ? 1.55 : 1.0;
      const speed = 96 * dribbleMult * lungeMult;
      p.vx = nx * speed;
      p.vy = ny * speed;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle = Math.atan2(ny, nx);
      p.stride += speed * dt * 0.11;
    } else if (inp.mouseFollow && inp.mouseActive) {
      moveToward(p, inp.mouseX, inp.mouseY, 96, dt, 10);
    } else if (p.lungeTimer > 0) {
      const speed = 96 * 1.5;
      p.vx = Math.cos(p.angle) * speed;
      p.vy = Math.sin(p.angle) * speed;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.stride += speed * dt * 0.11;
    } else {
      p.vx *= 0.72;
      p.vy *= 0.72;
    }
  }

  function updateP2Teammates(dt) {
    const mates = players.filter((p) => p.team === 'ai' && p.role !== 'gk' && p !== p2FocusedPlayer);
    const weHaveBall = ball.owner && ball.owner.team === 'ai';
    const closestMateToBall = [...mates].sort(
      (a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y)
    )[0];

    for (const p of mates) {
      let tx = p.homeX;
      let ty = p.homeY;
      if (weHaveBall) {
        const laneX = p.role === 'left' ? PITCH.cx - 175 : p.role === 'right' ? PITCH.cx + 175 : PITCH.cx;
        tx = clamp(p.homeX * 0.45 + laneX * 0.55, PITCH.left + 34, PITCH.right - 34);
        ty = clamp(ball.y + 110, PITCH.top + 105, PITCH.bottom - 60);
      } else if (!ball.owner && p === closestMateToBall && p2FocusedPlayer && dist(p.x, p.y, ball.x, ball.y) < dist(p2FocusedPlayer.x, p2FocusedPlayer.y, ball.x, ball.y)) {
        tx = ball.x;
        ty = ball.y;
      } else {
        tx = p.homeX * 0.68 + ball.x * 0.32;
        ty = clamp(p.homeY * 0.45 + (ball.y - 95) * 0.55, PITCH.top + 55, PITCH.bottom - 95);
      }
      moveToward(p, tx, ty, 66, dt, 20);
    }
  }

  function processGuestActions() {
    while (net.guestActions.length > 0) {
      const act = net.guestActions.shift();
      if (!p2FocusedPlayer) continue;
      if (act.kind === 'switch') {
        switchFocusToNearest('ai');
      } else if (act.kind === 'clickSwitch') {
        const mates = players.filter((p) => p.team === 'ai' && p.role !== 'gk');
        let clicked = null;
        let bestD = 36;
        for (const p of mates) {
          const d = dist(act.x, act.y, p.x, p.y);
          if (d < bestD) { bestD = d; clicked = p; }
        }
        if (clicked) p2FocusedPlayer = clicked;
      } else if (act.kind === 'lunge') {
        if ((p2FocusedPlayer.lungeCd || 0) <= 0) {
          p2FocusedPlayer.lungeTimer = 0.22;
          p2FocusedPlayer.lungeCd = 0.65;
        }
      } else if (act.kind === 'pass' || act.kind === 'shoot') {
        const canKick =
          ball.owner === p2FocusedPlayer ||
          (!ball.owner && dist(p2FocusedPlayer.x, p2FocusedPlayer.y, ball.x, ball.y) <= p2FocusedPlayer.radius + ball.radius + 18);
        if (canKick) {
          kickBall(p2FocusedPlayer, act.dirX, act.dirY, act.kind === 'shoot');
        }
      }
    }
  }

  function update(dt) {
    if (net.role === 'guest') {
      const now = performance.now();
      if (now - net.lastInputSent >= 33 && (state.mode === 'playing' || state.mode === 'setpiece')) {
        net.lastInputSent = now;
        let mx = 0;
        let my = 0;
        if (keys.has('KeyA')) mx -= 1;
        if (keys.has('KeyD')) mx += 1;
        if (keys.has('KeyW')) my -= 1;
        if (keys.has('KeyS')) my += 1;
        sendNet({
          type: 'input',
          mx,
          my,
          mouseX: mouse.x,
          mouseY: mouse.y,
          mouseActive: mouse.active,
          mouseFollow: state.mouseFollow,
        });
      }

      if (net.snapshot) {
        const s = net.snapshot;
        const alpha = Math.min(1, dt * 18);
        for (const sp of s.players) {
          const lp = players.find((p) => p.id === sp.id);
          if (lp) {
            lp.x += (sp.x - lp.x) * alpha;
            lp.y += (sp.y - lp.y) * alpha;
            lp.angle = sp.angle;
            lp.stride = sp.stride;
          }
        }
        ball.x += (s.ball.x - ball.x) * alpha;
        ball.y += (s.ball.y - ball.y) * alpha;
        ball.vx = s.ball.vx;
        ball.vy = s.ball.vy;
        ball.owner = s.ball.ownerId ? players.find((p) => p.id === s.ball.ownerId) || null : null;
      }
      return;
    }

    if (state.mode === 'offside') {
      state.goalTimer -= dt;
      if (state.goalTimer <= 0) {
        const defTeam = state.lastScorer === 'you' ? 'ai' : 'you';
        beginSetPiece(defTeam, 'freekick', ball.x, ball.y);
        sfx.whistle();
        if (net.role === 'host') {
          sendNet({ type: 'sfx', name: 'whistle' });
          broadcastState();
        }
      }
      return;
    }

    if (state.mode === 'goal') {
      state.goalTimer -= dt;
      if (state.goalTimer <= 0) {
        const kickoffTeam = state.lastScorer === 'you' ? 'ai' : 'you';
        resetPositions(kickoffTeam);
        beginSetPiece(kickoffTeam, 'kickoff', PITCH.cx, PITCH.cy + (kickoffTeam === 'you' ? 10 : -10));
        sfx.whistle();
        if (net.role === 'host') {
          sendNet({ type: 'sfx', name: 'whistle' });
          broadcastState();
        }
      }
      return;
    }

    if (state.mode === 'setpiece' && state.setPiece) {
      const sp = state.setPiece;
      const taker = sp.taker;
      if (taker) {
        // Allow taker to aim with WASD or Mouse
        if (taker === focusedPlayer) {
          let mx = 0;
          let my = 0;
          if (keys.has('KeyA')) mx -= 1;
          if (keys.has('KeyD')) mx += 1;
          if (keys.has('KeyW')) my -= 1;
          if (keys.has('KeyS')) my += 1;
          if (mx !== 0 || my !== 0) {
            taker.angle = Math.atan2(my, mx);
          } else if (state.mouseFollow && mouse.active) {
            taker.angle = Math.atan2(mouse.y - taker.y, mouse.x - taker.x);
          }
        } else if (net.role === 'host' && taker === p2FocusedPlayer) {
          processGuestActions();
          const inp = net.p2Input;
          if (inp.mx !== 0 || inp.my !== 0) {
            taker.angle = Math.atan2(inp.my, inp.mx);
          } else if (inp.mouseFollow && inp.mouseActive) {
            taker.angle = Math.atan2(inp.mouseY - taker.y, inp.mouseX - taker.x);
          }
        } else if (taker.team === 'ai' && net.role === 'offline') {
          sp.aiDelay -= dt;
          if (sp.aiDelay <= 0) {
            const mates = players.filter((p) => p.team === 'ai' && p !== taker && p.role !== 'gk');
            const target = mates[Math.floor(Math.random() * mates.length)];
            if (target) kickBall(taker, target.x - taker.x, target.y - taker.y, false);
            else kickBall(taker, 0, 1, false);
          }
        }
        ball.x = taker.x + Math.cos(taker.angle) * (taker.radius + ball.radius + 1);
        ball.y = taker.y + Math.sin(taker.angle) * (taker.radius + ball.radius + 1);
      }
      if (net.role === 'host') {
        const now = performance.now();
        if (now - net.lastSyncSent >= 33) {
          net.lastSyncSent = now;
          broadcastState();
        }
      }
      return;
    }

    if (state.mode === 'tutorial') {
      updateTutorial(dt);
      return;
    }

    if (state.mode === 'menu' && net.role === 'offline') {
      // Live background exhibition match behind the menu overlay
      for (const p of players) {
        if (p.tackleCd > 0) p.tackleCd -= dt;
        if (p.lungeCd > 0) p.lungeCd -= dt;
        if (p.lungeTimer > 0) p.lungeTimer -= dt;
      }
      const demoOutfield = players.filter((p) => p.team === 'you' && p.role !== 'gk');
      const sortedYou = [...demoOutfield].sort((a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y));
      const youPrimary = sortedYou[0];
      for (const p of demoOutfield) {
        if (ball.owner === p) {
          moveToward(p, PITCH.cx + Math.sin(performance.now() * 0.002 + p.num) * 50, PITCH.top + 60, 82, dt, 10);
          if (dist(p.x, p.y, PITCH.cx, PITCH.top) < 220 && Math.random() < 0.025) {
            kickBall(p, PITCH.cx - p.x, PITCH.top - p.y, true);
          }
        } else if (p === youPrimary && (!ball.owner || ball.owner.team !== 'you')) {
          moveToward(p, ball.x, ball.y, 76, dt, 8);
        } else {
          moveToward(p, p.homeX * 0.65 + ball.x * 0.35, clamp(ball.y + 80, PITCH.top + 80, PITCH.bottom - 65), 62, dt, 20);
        }
      }
      updateAiOutfield(dt);
      for (const gk of players.filter((p) => p.role === 'gk')) updateGoalkeeper(gk, dt);
      resolvePlayerCollisions();
      updateBall(dt);
      return;
    }

    if (state.mode !== 'playing') return;

    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      finishMatch();
      return;
    }

    for (const p of players) {
      if (p.tackleCd > 0) p.tackleCd -= dt;
      if (p.lungeCd > 0) p.lungeCd -= dt;
      if (p.lungeTimer > 0) p.lungeTimer -= dt;
    }

    updateFocusedPlayer(dt);
    updateYouTeammates(dt);

    if (net.role === 'host') {
      processGuestActions();
      updateRemotePlayer(dt);
      updateP2Teammates(dt);
    } else {
      updateAiOutfield(dt);
    }

    for (const gk of players.filter((p) => p.role === 'gk')) {
      updateGoalkeeper(gk, dt);
    }

    resolvePlayerCollisions();
    updateBall(dt);
    updateHud();

    if (net.role === 'host') {
      const now = performance.now();
      if (now - net.lastSyncSent >= 33) {
        net.lastSyncSent = now;
        broadcastState();
      }
    }
  }

  // Rendering
  function drawPitch() {
    // Alternating grass stripes (calm matte turf)
    const stripes = 10;
    const stripeH = PITCH.height / stripes;
    ctx.fillStyle = '#1b4d2c';
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#24663b' : '#205d35';
      ctx.fillRect(PITCH.left, PITCH.top + i * stripeH, PITCH.width, stripeH + 1);
    }

    // Pitch lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 2.2;

    // Outer boundary
    ctx.strokeRect(PITCH.left, PITCH.top, PITCH.width, PITCH.height);

    // Halfway line & center circle
    ctx.beginPath();
    ctx.moveTo(PITCH.left, PITCH.cy);
    ctx.lineTo(PITCH.right, PITCH.cy);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(PITCH.cx, PITCH.cy, 64, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(PITCH.cx, PITCH.cy, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Penalty boxes & 6-yard boxes
    const penW = 280;
    const penH = 92;
    const sixW = 144;
    const sixH = 36;

    // Top penalty area
    ctx.strokeRect(PITCH.cx - penW / 2, PITCH.top, penW, penH);
    ctx.strokeRect(PITCH.cx - sixW / 2, PITCH.top, sixW, sixH);
    ctx.beginPath();
    ctx.arc(PITCH.cx, PITCH.top + 68, 36, 0.22 * Math.PI, 0.78 * Math.PI);
    ctx.stroke();

    // Bottom penalty area
    ctx.strokeRect(PITCH.cx - penW / 2, PITCH.bottom - penH, penW, penH);
    ctx.strokeRect(PITCH.cx - sixW / 2, PITCH.bottom - sixH, sixW, sixH);
    ctx.beginPath();
    ctx.arc(PITCH.cx, PITCH.bottom - 68, 36, 1.22 * Math.PI, 1.78 * Math.PI);
    ctx.stroke();

    // Goal nets (Top & Bottom)
    drawGoalNet(GOAL_LEFT, PITCH.top - GOAL_DEPTH, GOAL_WIDTH, GOAL_DEPTH, true);
    drawGoalNet(GOAL_LEFT, PITCH.bottom, GOAL_WIDTH, GOAL_DEPTH, false);

    // Goalposts
    const posts = [
      [GOAL_LEFT, PITCH.top],
      [GOAL_RIGHT, PITCH.top],
      [GOAL_LEFT, PITCH.bottom],
      [GOAL_RIGHT, PITCH.bottom],
    ];
    for (const [px, py] of posts) {
      ctx.beginPath();
      ctx.arc(px, py, POST_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  function drawGoalNet(x, y, w, h, isTop) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    for (let gx = x; gx <= x + w; gx += 12) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy <= y + h; gy += 8) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (isTop) {
      ctx.moveTo(x, y + h);
      ctx.lineTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h);
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawPlayer(p) {
    const isYou = p.team === 'you';
    const localP = getLocalActivePlayer();
    const isLocalFocus = p === localP;
    const isRemoteFocus = net.role !== 'offline' && p !== localP && (p === focusedPlayer || p === p2FocusedPlayer);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Focused player halo
    if (isLocalFocus) {
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 6, 0, Math.PI * 2);
      ctx.strokeStyle = pendingArrow ? '#facc15' : '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (isRemoteFocus) {
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Drop shadow
    ctx.beginPath();
    ctx.ellipse(0, 5, p.radius, p.radius * 0.65, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fill();

    // Animated stick-figure feet/stride
    const swing = Math.sin(p.stride) * 4.5;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 2);
    ctx.lineTo(-4 + Math.cos(p.angle) * swing, 6 + Math.sin(p.angle) * swing);
    ctx.moveTo(4, 2);
    ctx.lineTo(4 - Math.cos(p.angle) * swing, 6 - Math.sin(p.angle) * swing);
    ctx.stroke();

    // Jersey / body dot
    ctx.beginPath();
    ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
    if (p.role === 'gk') {
      ctx.fillStyle = isYou ? '#facc15' : '#a855f7';
    } else {
      ctx.fillStyle = isYou ? '#0ea5e9' : '#f43f5e';
    }
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Facing indicator
    const fx = Math.cos(p.angle) * (p.radius + 2);
    const fy = Math.sin(p.angle) * (p.radius + 2);
    ctx.beginPath();
    ctx.arc(fx, fy, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Jersey number
    ctx.fillStyle = p.role === 'gk' && isYou ? '#0f172a' : '#ffffff';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), 0, 0.5);

    ctx.restore();
  }

  function drawBall() {
    // Motion trail
    for (let i = 0; i < ball.trail.length; i++) {
      const t = ball.trail[i];
      const alpha = ((i + 1) / ball.trail.length) * 0.25;
      ctx.beginPath();
      ctx.arc(t.x, t.y, ball.radius * 0.75, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.fill();
    }

    // Shadow
    ctx.beginPath();
    ctx.ellipse(ball.x + 1.5, ball.y + 3, ball.radius, ball.radius * 0.7, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fill();

    // Ball body
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();

    // Classic pentagon dot
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
  }

  function drawGoalBanner() {
    if (state.mode === 'setpiece' && state.setPiece) {
      const sp = state.setPiece;
      const isLocalTaker = sp.taker === getLocalActivePlayer();
      const label = sp.kind === 'freekick' ? 'FREE KICK' : 'KICKOFF';
      const msg = isLocalTaker
        ? `${label} — Left-Click / Arrow to Pass, Space to Shoot`
        : `${label} — Waiting for ${sp.team === 'you' ? 'P1' : net.role === 'offline' ? 'AI' : 'P2'}...`;
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.fillRect(PITCH.cx - 210, PITCH.top + 8, 420, 32);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(PITCH.cx - 210, PITCH.top + 8, 420, 32);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, PITCH.cx, PITCH.top + 24);
      ctx.restore();
      return;
    }
    if (state.mode !== 'goal' && state.mode !== 'offside') return;
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(PITCH.left + 32, PITCH.cy - 44, PITCH.width - 64, 88);
    ctx.strokeStyle =
      state.mode === 'offside' ? '#facc15' : state.lastScorer === 'you' ? '#38bdf8' : '#fb7185';
    ctx.lineWidth = 3;
    ctx.strokeRect(PITCH.left + 32, PITCH.cy - 44, PITCH.width - 64, 88);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(state.bannerText, PITCH.cx, PITCH.cy - 6);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(state.bannerSub, PITCH.cx, PITCH.cy + 22);
    ctx.restore();
  }

  function drawTutorialHints() {
    if (state.mode !== 'tutorial' || tutorial.stepDone) return;
    const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.007);
    ctx.save();
    if (tutorial.step === 2) {
      const mate = players.find((p) => p.id === 'you-1');
      if (mate && focusedPlayer) {
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.45 + pulse * 0.45})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(focusedPlayer.x, focusedPlayer.y);
        ctx.lineTo(mate.x, mate.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(mate.x, mate.y, mate.radius + 9 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (tutorial.step === 3) {
      const other = players.find((p) => p.team === 'you' && p !== focusedPlayer);
      if (other) {
        ctx.strokeStyle = `rgba(250, 204, 21, ${0.5 + pulse * 0.45})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(other.x, other.y, other.radius + 9 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (tutorial.step === 4) {
      ctx.strokeStyle = `rgba(52, 211, 153, ${0.5 + pulse * 0.45})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(GOAL_LEFT - 4, PITCH.top - GOAL_DEPTH - 4, GOAL_WIDTH + 8, GOAL_DEPTH + 8);
    } else if (tutorial.step === 5) {
      const opp = players.find((p) => p.team === 'ai');
      if (opp) {
        ctx.strokeStyle = `rgba(251, 113, 133, ${0.5 + pulse * 0.45})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(opp.x, opp.y, opp.radius + 9 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function render() {
    drawPitch();
    drawTutorialHints();
    const localP = getLocalActivePlayer();
    if (isInteractiveMode() && state.mouseFollow && mouse.active && localP && ball.owner === localP) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(localP.x, localP.y);
      ctx.lineTo(mouse.x, mouse.y);
      ctx.stroke();
      ctx.restore();
    }
    for (const p of players) {
      drawPlayer(p);
    }
    drawBall();
    drawGoalBanner();
  }

  // Online Lobby & PeerJS Wiring
  function cleanupOnline() {
    if (net.conn) { try { net.conn.close(); } catch {} }
    if (net.peer) { try { net.peer.destroy(); } catch {} }
    net.role = 'offline';
    net.peer = null;
    net.conn = null;
    net.connected = false;
    net.snapshot = null;
    net.guestActions.length = 0;
    onlineSetupEl.classList.remove('hidden');
    onlineStatusEl.classList.add('hidden');
    roomCodeRowEl.classList.add('hidden');
    startBtn.classList.remove('hidden');
    startBtn.textContent = 'Kick Off vs AI';
    onlineBtn.classList.remove('active');
    updateTeamLabels();
  }

  function setOnlineStatus(msg, showCode = false) {
    onlineSetupEl.classList.add('hidden');
    onlineStatusEl.classList.remove('hidden');
    onlineStatusTextEl.textContent = msg;
    roomCodeRowEl.classList.toggle('hidden', !showCode);
  }

  function setupPeerConnection(conn) {
    net.conn = conn;
    conn.on('open', () => {
      net.connected = true;
      track('online_connected', { role: net.role });
      onlineBtn.classList.add('active');
      if (net.role === 'host') {
        startNewMatch();
      } else {
        createTeamPlayers();
        updateTeamLabels();
        overlayEl.classList.add('hidden');
      }
    });

    conn.on('data', (data) => {
      if (!data || typeof data !== 'object') return;
      if (net.role === 'host') {
        if (data.type === 'input') {
          net.p2Input = data;
        } else if (data.type === 'action') {
          net.guestActions.push(data);
        }
      } else if (net.role === 'guest') {
        if (data.type === 'state') {
          applySnapshot(data);
        } else if (data.type === 'sfx') {
          if (data.name === 'kick') sfx.kick(false);
          else if (data.name === 'kickPower') sfx.kick(true);
          else if (data.name === 'whistle') sfx.whistle();
          else if (data.name === 'post') sfx.post();
          else if (data.name === 'save') sfx.save();
          else if (data.name === 'goal') sfx.goal();
        }
      }
    });

    conn.on('close', () => {
      cleanupOnline();
      overlayTitleEl.textContent = 'Opponent Disconnected';
      overlaySubtitleEl.textContent = 'Returned to solo mode';
      overlayEl.classList.remove('hidden');
    });
  }

  onlineBtn.addEventListener('click', () => {
    overlayEl.classList.remove('hidden');
  });

  hostBtn.addEventListener('click', () => {
    if (typeof window.Peer === 'undefined') {
      setOnlineStatus('Online requires internet (PeerJS failed to load).');
      return;
    }
    cleanupOnline();
    const digits = String(Math.floor(1000 + Math.random() * 9000));
    const code = `OTG-${digits}`;
    net.role = 'host';
    track('online_host');
    net.roomCode = code;
    roomCodeDisplayEl.textContent = code;
    setOnlineStatus('Creating room...', true);

    const peer = new window.Peer(`football-otg-${digits}`);
    net.peer = peer;
    peer.on('open', () => {
      setOnlineStatus('Share this code with your friend:', true);
    });
    peer.on('connection', (conn) => {
      setOnlineStatus('Friend joined! Starting...', false);
      setupPeerConnection(conn);
    });
    peer.on('error', (err) => {
      setOnlineStatus(`Connection error: ${err.type || 'retry'}`);
    });
  });

  joinBtn.addEventListener('click', () => {
    if (typeof window.Peer === 'undefined') {
      setOnlineStatus('Online requires internet (PeerJS failed to load).');
      return;
    }
    const raw = joinCodeInput.value.trim().toUpperCase();
    const digits = raw.replace(/^OTG-?/, '').replace(/\D/g, '');
    if (digits.length < 4) {
      joinCodeInput.focus();
      return;
    }
    cleanupOnline();
    net.role = 'guest';
    track('online_join');
    setOnlineStatus(`Joining OTG-${digits}...`, false);

    const peer = new window.Peer();
    net.peer = peer;
    peer.on('open', () => {
      const conn = peer.connect(`football-otg-${digits}`, { reliable: true });
      setupPeerConnection(conn);
    });
    peer.on('error', (err) => {
      setOnlineStatus(`Could not join: ${err.type || 'check code'}`);
    });
  });

  copyCodeBtn.addEventListener('click', () => {
    navigator.clipboard?.writeText(roomCodeDisplayEl.textContent).catch(() => {});
    copyCodeBtn.textContent = 'Copied!';
    setTimeout(() => { copyCodeBtn.textContent = 'Copy'; }, 1200);
  });

  cancelOnlineBtn.addEventListener('click', cleanupOnline);
  tutorialBtn.addEventListener('click', () => {
    setControlsOpen(false);
    startTutorial();
  });
  tutorialSkipBtn.addEventListener('click', () => finishTutorial(true));

  function loop(now) {
    const dt = Math.min(0.035, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Initialize
  createTeamPlayers();
  resetPositions('you');
  updateHud();
  try {
    if (!localStorage.getItem('football_otg_tutorial_done')) {
      startTutorial();
    }
  } catch {}
  requestAnimationFrame(loop);
})();
