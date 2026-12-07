// Rooftop Derby — fast 3v3 street soccer on a rain-slick rooftop pitch at dusk.
// Plain canvas + vanilla JS. No libraries, no network, no assets: all art is drawn
// in code and all sound is WebAudio oscillators.
(function () {
  'use strict';

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  // ---- pitch geometry -------------------------------------------------------
  var W = 960, H = 600;
  var PITCH = { x: 44, y: 96, w: 872, h: 464 };   // playable rectangle
  var GOAL_CY = PITCH.y + PITCH.h / 2;           // 328
  var GOAL_HALF = 58;                            // half-height of the mouth
  var MID_X = PITCH.x + PITCH.w / 2;
  var MATCH_LEN = 180;                           // 3 minutes
  var WIN_SCORE = 3;

  // ---- teams ----------------------------------------------------------------
  var HOME = { name: 'YOU', color: '#22d3ee', dark: '#0e7490', num: '9' };
  var AWAY = { name: 'RIVALS', color: '#fb7185', dark: '#9f1239', num: '7' };

  // ---- state ----------------------------------------------------------------
  var state = 'title';      // title | playing | goal | fulltime
  var clock = MATCH_LEN;    // seconds remaining
  var score = [0, 0];
  var goalTimer = 0;
  var goalScorer = 0;       // team that just scored
  var lastTime = 0;
  var elapsed = 0;
  var message = '';
  var messageTimer = 0;
  var muted = false;

  var keys = {};
  var rain = [];
  for (var i = 0; i < 90; i++) {
    rain.push({ x: Math.random() * W, y: Math.random() * H, s: 420 + Math.random() * 260, l: 10 + Math.random() * 14 });
  }

  // ---- audio (WebAudio oscillators only) ------------------------------------
  var audioCtx = null;
  function audio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, ac.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.12, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + dur);
  }
  function sfxKick() { tone(150, 0.12, 'sine', 0.22, 55); tone(900, 0.05, 'square', 0.05); }
  function sfxPass() { tone(520, 0.07, 'triangle', 0.10, 760); }
  function sfxWhistle(long) {
    tone(2350, long ? 0.7 : 0.22, 'square', 0.07);
    if (long) setTimeout(function () { tone(2350, 0.5, 'square', 0.07); }, 260);
  }
  function sfxGoal() {
    var notes = [523, 659, 784, 1047];
    notes.forEach(function (f, i) { setTimeout(function () { tone(f, 0.22, 'triangle', 0.16); }, i * 110); });
  }
  function sfxBounce() { tone(190, 0.05, 'sine', 0.06, 120); }

  // ---- entities ---------------------------------------------------------------
  var ball = { x: MID_X, y: GOAL_CY, vx: 0, vy: 0, r: 9 };
  var carrier = null;       // player object currently dribbling the ball
  var tackleTime = {};      // player id -> seconds spent tackling the carrier

  function makePlayer(team, role, num, x, y) {
    return { team: team, role: role, num: num, x: x, y: y, vx: 0, vy: 0,
             speed: team === 0 ? 250 : 238, face: team === 0 ? 1 : -1,
             shootCd: 0, passCd: 0, home: false };
  }

  var players = [];
  function resetPositions(kickoffTeam) {
    players = [
      makePlayer(0, 'striker', '9', MID_X - 150, GOAL_CY - 70),
      makePlayer(0, 'mid', '8', MID_X - 260, GOAL_CY + 90),
      makePlayer(0, 'keeper', '1', PITCH.x + 42, GOAL_CY),
      makePlayer(1, 'striker', '7', MID_X + 150, GOAL_CY + 70),
      makePlayer(1, 'mid', '6', MID_X + 260, GOAL_CY - 90),
      makePlayer(1, 'keeper', '1', PITCH.x + PITCH.w - 42, GOAL_CY)
    ];
    players[0].home = true;      // the human controls striker #9
    players.forEach(function (p) { p.vx = 0; p.vy = 0; });
    ball.x = MID_X; ball.y = GOAL_CY; ball.vx = 0; ball.vy = 0;
    carrier = kickoffTeam === 1 ? players[3] : players[0];
    if (carrier) { ball.x = carrier.x + (carrier.team === 0 ? 16 : -16); ball.y = carrier.y; }
    tackleTime = {};
  }
  resetPositions(0);

  function human() { return players[0]; }
  function teamOf(t) { return players.filter(function (p) { return p.team === t; }); }
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }

  // ---- actions ----------------------------------------------------------------
  function shoot(p, power) {
    var goalX = p.team === 0 ? PITCH.x + PITCH.w : PITCH.x;
    var aimY = GOAL_CY + (Math.random() * 70 - 35);
    var dx = goalX - ball.x, dy = aimY - ball.y;
    var d = Math.sqrt(dx * dx + dy * dy) || 1;
    ball.vx = dx / d * power; ball.vy = dy / d * power;
    carrier = null; p.shootCd = 0.9; sfxKick();
  }
  function passBall(p) {
    var mates = teamOf(p.team).filter(function (m) { return m !== p; });
    var best = null, bestScore = -1e9;
    mates.forEach(function (m) {
      var fwd = p.team === 0 ? (m.x - p.x) : (p.x - m.x);
      var s = fwd * 1.6 - dist(p.x, p.y, m.x, m.y) * 0.4 + (m.role === 'striker' ? 60 : 0);
      if (s > bestScore) { bestScore = s; best = m; }
    });
    if (!best) return;
    var dx = best.x - ball.x, dy = best.y - ball.y;
    var d = Math.sqrt(dx * dx + dy * dy) || 1;
    var sp = Math.min(430, 260 + d * 0.55);
    ball.vx = dx / d * sp; ball.vy = dy / d * sp;
    carrier = null; p.passCd = 0.7; sfxPass();
  }

  function onGoal(team) {
    score[team]++;
    goalScorer = team;
    state = 'goal'; goalTimer = 2.4;
    ball.vx = 0; ball.vy = 0; carrier = null;
    sfxGoal(); sfxWhistle(false);
    if (score[team] >= WIN_SCORE) { message = ''; }
  }

  function endMatch() {
    state = 'fulltime';
    sfxWhistle(true);
  }

  function startMatch() {
    score = [0, 0]; clock = MATCH_LEN; state = 'playing';
    resetPositions(0);
    message = 'KICK OFF!'; messageTimer = 1.4;
    sfxWhistle(false);
  }

  // ---- AI ---------------------------------------------------------------------
  function steer(p, tx, ty, dt, speedMul) {
    var dx = tx - p.x, dy = ty - p.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d < 4) { p.vx *= 0.8; p.vy *= 0.8; return; }
    var sp = p.speed * (speedMul || 1);
    var wantVx = dx / d * sp, wantVy = dy / d * sp;
    p.vx += (wantVx - p.vx) * Math.min(1, dt * 8);
    p.vy += (wantVy - p.vy) * Math.min(1, dt * 8);
    if (Math.abs(p.vx) > 4) p.face = p.vx > 0 ? 1 : -1;
  }

  function formationSpot(p) {
    // home base spots mirror across the middle for the away team
    var bx = PITCH.x + PITCH.w * 0.30, by = GOAL_CY;
    if (p.role === 'mid') { bx = PITCH.x + PITCH.w * 0.42; by = GOAL_CY + (p.team === 0 ? 110 : -110); }
    if (p.role === 'striker') { bx = PITCH.x + PITCH.w * 0.55; by = GOAL_CY + (p.team === 0 ? -80 : 80); }
    if (p.role === 'keeper') { bx = PITCH.x + 46; by = GOAL_CY; }
    if (p.team === 1) bx = PITCH.x + PITCH.w - (bx - PITCH.x);
    // drift toward the ball a little so the shape stays alive
    var drift = 0.18;
    return { x: bx + (ball.x - MID_X) * drift, y: by + (ball.y - GOAL_CY) * drift * 0.6 };
  }

  function aiThink(p, dt) {
    if (p.shootCd > 0) p.shootCd -= dt;
    if (p.passCd > 0) p.passCd -= dt;
    var myGoalX = p.team === 0 ? PITCH.x : PITCH.x + PITCH.w;
    var oppGoalX = p.team === 0 ? PITCH.x + PITCH.w : PITCH.x;
    var ballFree = !carrier;
    var nearestMine = null, nearestD = 1e9;
    teamOf(p.team).forEach(function (m) {
      var d = dist(m.x, m.y, ball.x, ball.y);
      if (d < nearestD) { nearestD = d; nearestMine = m; }
    });

    if (carrier === p) {
      // I have the ball: dribble at their goal, shoot in range, pass if crowded.
      var dGoal = dist(p.x, p.y, oppGoalX, GOAL_CY);
      var oppNear = 0;
      teamOf(1 - p.team).forEach(function (o) { if (dist(o.x, o.y, p.x, p.y) < 70) oppNear++; });
      if (dGoal < 215 && p.shootCd <= 0) { shoot(p, 560); return; }
      if (oppNear >= 2 && p.passCd <= 0 && Math.random() < dt * 2.2) { passBall(p); return; }
      steer(p, oppGoalX, GOAL_CY + Math.sin(elapsed * 1.3 + p.num.charCodeAt(0)) * 60, dt, 0.92);
      return;
    }

    if (carrier && carrier.team === p.team) {
      // teammate has it: support — push up, stay open.
      var spot = formationSpot(p);
      var push = p.team === 0 ? 90 : -90;
      steer(p, spot.x + push, spot.y, dt, 0.85);
      return;
    }

    if (ballFree || (carrier && carrier.team !== p.team)) {
      if (nearestMine === p) {
        // chase the ball (or the carrier) to win it back
        steer(p, ball.x, ball.y, dt, 1.0);
      } else {
        // hold shape, shade toward the ball
        var s2 = formationSpot(p);
        steer(p, s2.x, s2.y, dt, 0.8);
      }
      return;
    }

    var s3 = formationSpot(p);
    steer(p, s3.x, s3.y, dt, 0.8);
  }

  // ---- update -------------------------------------------------------------------
  function update(dt) {
    elapsed += dt;
    // rain always falls
    for (var i = 0; i < rain.length; i++) {
      var r = rain[i];
      r.y += r.s * dt; r.x -= r.s * dt * 0.18;
      if (r.y > H) { r.y = -20; r.x = Math.random() * (W + 60); }
      if (r.x < -20) r.x = W + 10;
    }
    if (messageTimer > 0) messageTimer -= dt;

    if (state === 'goal') {
      goalTimer -= dt;
      if (goalTimer <= 0) {
        if (score[goalScorer] >= WIN_SCORE) { endMatch(); }
        else { resetPositions(1 - goalScorer); state = 'playing'; }
      }
      return;
    }
    if (state !== 'playing') return;

    clock -= dt;
    if (clock <= 0) { clock = 0; endMatch(); return; }

    // --- human control ---
    var h = human();
    var mx = 0, my = 0;
    if (keys['arrowleft'] || keys['a']) mx -= 1;
    if (keys['arrowright'] || keys['d']) mx += 1;
    if (keys['arrowup'] || keys['w']) my -= 1;
    if (keys['arrowdown'] || keys['s']) my += 1;
    if (mx || my) {
      var ml = Math.sqrt(mx * mx + my * my);
      h.vx = mx / ml * h.speed; h.vy = my / ml * h.speed;
      h.face = mx !== 0 ? (mx > 0 ? 1 : -1) : h.face;
    } else { h.vx *= 0.86; h.vy *= 0.86; }
    if (h.shootCd > 0) h.shootCd -= dt;
    if (h.passCd > 0) h.passCd -= dt;

    if (carrier === h) {
      if (keys[' '] && h.shootCd <= 0) { shoot(h, 620); keys[' '] = false; }
      else if (keys['x'] && h.passCd <= 0) { passBall(h); keys['x'] = false; }
    }

    // --- AI ---
    for (var i = 1; i < players.length; i++) aiThink(players[i], dt);

    // --- integrate players, clamp to pitch ---
    players.forEach(function (p) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.x = Math.max(PITCH.x + 14, Math.min(PITCH.x + PITCH.w - 14, p.x));
      p.y = Math.max(PITCH.y + 14, Math.min(PITCH.y + PITCH.h - 14, p.y));
    });

    // --- ball ---
    if (carrier) {
      // dribble: ball glued just ahead of the carrier
      var fx = carrier.face;
      ball.x = carrier.x + fx * 17;
      ball.y = carrier.y + 6;
      ball.vx = carrier.vx; ball.vy = carrier.vy;
      // opponents can tackle the carrier
      teamOf(1 - carrier.team).forEach(function (o) {
        if (o.role === 'keeper') return;
        if (dist(o.x, o.y, carrier.x, carrier.y) < 26) {
          var id = o.num + '-' + o.team;
          tackleTime[id] = (tackleTime[id] || 0) + dt;
          if (tackleTime[id] > 0.35) {
            carrier = o; tackleTime = {};
            ball.x = o.x + (o.team === 0 ? 16 : -16); ball.y = o.y;
            tone(300, 0.08, 'square', 0.08, 180);
          }
        } else { tackleTime[o.num + '-' + o.team] = 0; }
      });
    } else {
      ball.x += ball.vx * dt; ball.y += ball.vy * dt;
      ball.vx *= Math.pow(0.35, dt); ball.vy *= Math.pow(0.35, dt); // slick-rooftop friction
      if (Math.abs(ball.vx) < 6) ball.vx = 0;
      if (Math.abs(ball.vy) < 6) ball.vy = 0;

      // pick-up: a player running onto a loose ball traps it
      for (var j = 0; j < players.length; j++) {
        var p2 = players[j];
        if (dist(p2.x, p2.y, ball.x, ball.y) < 24 && Math.abs(ball.vx) + Math.abs(ball.vy) < 430) {
          carrier = p2;
          ball.x = p2.x + (p2.team === 0 ? 16 : -16); ball.y = p2.y;
          ball.vx = 0; ball.vy = 0;
          break;
        }
      }

      // walls: bounce everywhere except inside a goal mouth
      var inMouth = Math.abs(ball.y - GOAL_CY) < GOAL_HALF;
      if (ball.x - ball.r <= PITCH.x) {
        if (inMouth) { onGoal(1); return; }
        ball.x = PITCH.x + ball.r; ball.vx = Math.abs(ball.vx) * 0.62; sfxBounce();
      }
      if (ball.x + ball.r >= PITCH.x + PITCH.w) {
        if (inMouth) { onGoal(0); return; }
        ball.x = PITCH.x + PITCH.w - ball.r; ball.vx = -Math.abs(ball.vx) * 0.62; sfxBounce();
      }
      if (ball.y - ball.r <= PITCH.y) { ball.y = PITCH.y + ball.r; ball.vy = Math.abs(ball.vy) * 0.62; sfxBounce(); }
      if (ball.y + ball.r >= PITCH.y + PITCH.h) { ball.y = PITCH.y + PITCH.h - ball.r; ball.vy = -Math.abs(ball.vy) * 0.62; sfxBounce(); }
    }
  }

  // ---- drawing ------------------------------------------------------------------
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawSkyline() {
    var sky = ctx.createLinearGradient(0, 0, 0, PITCH.y);
    sky.addColorStop(0, '#1b1440'); sky.addColorStop(0.6, '#3b2060'); sky.addColorStop(1, '#7a2d5e');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, PITCH.y + 2);
    // sun sinking behind the skyline
    var sun = ctx.createRadialGradient(700, 78, 4, 700, 78, 60);
    sun.addColorStop(0, 'rgba(255, 190, 90, 0.95)'); sun.addColorStop(1, 'rgba(255, 120, 80, 0)');
    ctx.fillStyle = sun; ctx.fillRect(620, 0, 170, PITCH.y);
    // buildings
    ctx.fillStyle = '#14102e';
    var bx = 0, seed = 7;
    while (bx < W) {
      seed = (seed * 16807) % 2147483647;
      var bw = 34 + (seed % 46), bh = 26 + (seed % 52);
      ctx.fillRect(bx, PITCH.y - bh, bw, bh);
      ctx.fillStyle = 'rgba(255, 214, 120, 0.75)';
      for (var wy = PITCH.y - bh + 6; wy < PITCH.y - 8; wy += 12) {
        for (var wx = bx + 6; wx < bx + bw - 6; wx += 12) {
          if ((wx * 7 + wy * 13) % 5 === 0) ctx.fillRect(wx, wy, 4, 6);
        }
      }
      ctx.fillStyle = '#14102e';
      bx += bw + 4;
    }
    // neon floodlight masts
    [[70, 1], [890, -1]].forEach(function (m) {
      var mx = m[0];
      ctx.strokeStyle = '#2a2f4a'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(mx, PITCH.y); ctx.lineTo(mx, 18); ctx.stroke();
      var glow = ctx.createRadialGradient(mx, 22, 2, mx, 22, 90);
      glow.addColorStop(0, 'rgba(190, 242, 255, 0.9)'); glow.addColorStop(1, 'rgba(190, 242, 255, 0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(mx, 22, 90, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e8fbff'; ctx.beginPath(); ctx.arc(mx, 22, 7, 0, Math.PI * 2); ctx.fill();
    });
  }

  function drawPitch() {
    var g = ctx.createLinearGradient(0, PITCH.y, 0, PITCH.y + PITCH.h);
    g.addColorStop(0, '#0f5132'); g.addColorStop(0.5, '#14663f'); g.addColorStop(1, '#0d4a2e');
    ctx.fillStyle = g; ctx.fillRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
    // mow stripes
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    for (var sx = 0; sx < 8; sx += 2) ctx.fillRect(PITCH.x + sx * PITCH.w / 8, PITCH.y, PITCH.w / 8, PITCH.h);
    // rain-slick shine streaks
    ctx.fillStyle = 'rgba(160, 220, 255, 0.06)';
    for (var i = 0; i < 6; i++) {
      var sy = PITCH.y + 40 + i * 72 + Math.sin(elapsed * 0.7 + i) * 6;
      ctx.fillRect(PITCH.x + 30, sy, PITCH.w - 60, 10);
    }
    // puddle glints
    ctx.fillStyle = 'rgba(180, 230, 255, 0.10)';
    [[300, 220], [640, 420], [520, 180]].forEach(function (p) {
      ctx.beginPath(); ctx.ellipse(p[0], p[1], 46, 10, 0, 0, Math.PI * 2); ctx.fill();
    });
    // lines
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
    ctx.beginPath(); ctx.moveTo(MID_X, PITCH.y); ctx.lineTo(MID_X, PITCH.y + PITCH.h); ctx.stroke();
    ctx.beginPath(); ctx.arc(MID_X, GOAL_CY, 62, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(MID_X, GOAL_CY, 3, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    // boxes
    ctx.strokeRect(PITCH.x, GOAL_CY - 110, 96, 220);
    ctx.strokeRect(PITCH.x + PITCH.w - 96, GOAL_CY - 110, 96, 220);
    ctx.strokeRect(PITCH.x, GOAL_CY - 58, 40, 116);
    ctx.strokeRect(PITCH.x + PITCH.w - 40, GOAL_CY - 58, 40, 116);
    // rooftop edge + hazard stripes below the pitch
    ctx.fillStyle = '#1a1d2e'; ctx.fillRect(0, PITCH.y + PITCH.h, W, H - (PITCH.y + PITCH.h));
    ctx.fillStyle = '#facc15';
    for (var hx = 0; hx < W; hx += 36) {
      ctx.beginPath(); ctx.moveTo(hx, PITCH.y + PITCH.h + 4); ctx.lineTo(hx + 18, PITCH.y + PITCH.h + 4);
      ctx.lineTo(hx + 10, PITCH.y + PITCH.h + 16); ctx.lineTo(hx - 8, PITCH.y + PITCH.h + 16); ctx.closePath(); ctx.fill();
    }
  }

  function drawGoal(x, isLeft) {
    var gx = isLeft ? x : x - 26;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(gx, GOAL_CY - GOAL_HALF, 26, GOAL_HALF * 2);
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 3;
    ctx.strokeRect(gx, GOAL_CY - GOAL_HALF, 26, GOAL_HALF * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
    for (var ny = GOAL_CY - GOAL_HALF + 12; ny < GOAL_CY + GOAL_HALF; ny += 12) {
      ctx.beginPath(); ctx.moveTo(gx, ny); ctx.lineTo(gx + 26, ny); ctx.stroke();
    }
    for (var nx = gx + 8; nx < gx + 26; nx += 8) {
      ctx.beginPath(); ctx.moveTo(nx, GOAL_CY - GOAL_HALF); ctx.lineTo(nx, GOAL_CY + GOAL_HALF); ctx.stroke();
    }
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.arc(isLeft ? x : x, GOAL_CY - GOAL_HALF, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(isLeft ? x : x, GOAL_CY + GOAL_HALF, 4, 0, Math.PI * 2); ctx.fill();
  }

  function drawPlayer(p) {
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 13, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
    var team = p.team === 0 ? HOME : AWAY;
    ctx.fillStyle = team.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = team.dark;
    ctx.stroke();
    // facing tick
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.face * 12, p.y - 3); ctx.stroke();
    // number
    ctx.fillStyle = '#0b0e1a'; ctx.font = 'bold 11px Verdana, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(p.num, p.x, p.y + 0.5);
    // human marker
    if (p.home) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 24); ctx.lineTo(p.x - 6, p.y - 33); ctx.lineTo(p.x + 6, p.y - 33); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 18, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function drawBall() {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(ball.x, ball.y + 8, 9, 3.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(ball.x - 2, ball.y - 2, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(ball.x + 4, ball.y + 4, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(ball.x + 4, ball.y - 4, 1.8, 0, Math.PI * 2); ctx.fill();
  }

  function fmtClock(s) {
    var m = Math.floor(s / 60), ss = Math.floor(s % 60);
    return m + ':' + (ss < 10 ? '0' : '') + ss;
  }

  function drawHUD() {
    // scoreboard bar
    ctx.fillStyle = 'rgba(8, 10, 24, 0.85)';
    roundRect(W / 2 - 220, 10, 440, 46, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 20px Verdana, sans-serif';
    ctx.fillStyle = HOME.color; ctx.fillText(HOME.name, W / 2 - 150, 33);
    ctx.fillStyle = '#fff'; ctx.fillText(score[0] + '  —  ' + score[1], W / 2, 33);
    ctx.fillStyle = AWAY.color; ctx.fillText(AWAY.name, W / 2 + 150, 33);
    // clock pill, right of the board
    ctx.fillStyle = 'rgba(8, 10, 24, 0.85)';
    roundRect(W / 2 + 232, 10, 96, 46, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.6)'; ctx.stroke();
    ctx.fillStyle = '#facc15'; ctx.font = 'bold 19px Verdana, sans-serif';
    ctx.fillText(fmtClock(clock), W / 2 + 280, 33);
    // left pill: first to 3
    ctx.fillStyle = 'rgba(8, 10, 24, 0.85)';
    roundRect(W / 2 - 328, 10, 96, 46, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.stroke();
    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 13px Verdana, sans-serif';
    ctx.fillText('FIRST TO 3', W / 2 - 280, 33);
    // title strip
    ctx.textAlign = 'left'; ctx.font = 'bold 15px Verdana, sans-serif';
    ctx.fillStyle = '#f472b6';
    ctx.fillText('ROOFTOP DERBY', 14, 26);
    ctx.fillStyle = '#94a3b8'; ctx.font = '12px Verdana, sans-serif';
    ctx.fillText('3v3 street soccer', 14, 44);
    // controls reminder, bottom right
    ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.font = '12px Verdana, sans-serif';
    ctx.fillText('WASD move · SPACE shoot · X pass', W - 14, H - 10);
  }

  function drawRain() {
    ctx.strokeStyle = 'rgba(190, 220, 255, 0.28)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (var i = 0; i < rain.length; i++) {
      var r = rain[i];
      ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - r.l * 0.18, r.y + r.l);
    }
    ctx.stroke();
  }

  function drawOverlay(title, sub, accent) {
    ctx.fillStyle = 'rgba(5, 7, 18, 0.62)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = accent || '#facc15';
    ctx.font = 'bold 52px Verdana, sans-serif';
    ctx.fillText(title, W / 2, H / 2 - 40);
    ctx.fillStyle = '#f1f5f9'; ctx.font = '20px Verdana, sans-serif';
    ctx.fillText(sub, W / 2, H / 2 + 22);
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawSkyline();
    drawPitch();
    drawGoal(PITCH.x, true);
    drawGoal(PITCH.x + PITCH.w, false);
    players.forEach(drawPlayer);
    drawBall();
    drawRain();
    drawHUD();
    if (messageTimer > 0 && message) {
      ctx.textAlign = 'center'; ctx.font = 'bold 26px Verdana, sans-serif';
      ctx.fillStyle = '#facc15'; ctx.fillText(message, W / 2, 130);
    }
    if (state === 'title') {
      drawOverlay('ROOFTOP DERBY', '3v3 street soccer on a rainy rooftop — first to 3 goals wins', '#22d3ee');
      ctx.fillStyle = '#e2e8f0'; ctx.font = '18px Verdana, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('You are striker #9 (cyan, yellow marker) — press ENTER or click to kick off', W / 2, H / 2 + 62);
      ctx.fillText('WASD / arrows to move · SPACE to shoot · X to pass', W / 2, H / 2 + 92);
    } else if (state === 'goal') {
      ctx.textAlign = 'center';
      ctx.font = 'bold 58px Verdana, sans-serif';
      ctx.fillStyle = goalScorer === 0 ? HOME.color : AWAY.color;
      ctx.fillText('GOAL!', W / 2, H / 2 - 30);
      ctx.fillStyle = '#fff'; ctx.font = '24px Verdana, sans-serif';
      ctx.fillText((goalScorer === 0 ? HOME.name : AWAY.name) + ' score — ' + score[0] + ' : ' + score[1], W / 2, H / 2 + 24);
    } else if (state === 'fulltime') {
      var winner = score[0] === score[1] ? -1 : (score[0] > score[1] ? 0 : 1);
      var title = winner === -1 ? 'DRAW!' : (winner === 0 ? 'YOU WIN!' : 'RIVALS WIN');
      var sub = 'Final score  ' + score[0] + ' : ' + score[1] + '  —  press ENTER to play again';
      drawOverlay(title, sub, winner === 0 ? '#22d3ee' : (winner === 1 ? '#fb7185' : '#facc15'));
    }
  }

  // ---- input --------------------------------------------------------------------
  window.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase();
    if (k === ' ') { keys[' '] = true; e.preventDefault(); }
    else keys[k] = true;
    if (k === 'enter') {
      if (state === 'title' || state === 'fulltime') startMatch();
    }
    if (k === 'm') muted = !muted;
    audio();
  });
  window.addEventListener('keyup', function (e) {
    var k = e.key.toLowerCase();
    if (k === ' ') keys[' '] = false; else keys[k] = false;
  });
  canvas.addEventListener('click', function () {
    audio();
    if (state === 'title' || state === 'fulltime') startMatch();
  });

  // ---- scene presets for screenshots / testing ----------------------------------
  function applyScene(name) {
    if (name === 'attack') {
      state = 'playing'; score = [1, 0]; clock = 154;
      resetPositions(0);
      var h = human();
      h.x = 700; h.y = 300;
      carrier = h; ball.x = 717; ball.y = 306;
      players[4].x = 760; players[4].y = 380;
      players[3].x = 800; players[3].y = 260;
    } else if (name === 'goal') {
      state = 'goal'; goalTimer = 2.4; goalScorer = 0; score = [1, 0]; clock = 132;
      resetPositions(0);
    } else if (name === 'end') {
      state = 'fulltime'; score = [3, 2]; clock = 0;
      resetPositions(0);
    } else if (name === 'play') {
      startMatch();
    }
  }
  var params = new URLSearchParams(window.location.search);
  var scene = params.get('scene');
  if (scene) applyScene(scene);

  // ---- main loop ------------------------------------------------------------------
  function frame(t) {
    var dt = lastTime ? Math.min(0.05, (t - lastTime) / 1000) : 0.016;
    lastTime = t;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // test hook (used by the author's own headless play-tests, not by the game)
  window.__rooftop = {
    get state() { return state; },
    get score() { return score.slice(); },
    get clock() { return clock; },
    get ball() { return { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy }; },
    get carrier() { return carrier ? carrier.team + ':' + carrier.num : null; },
    setClock: function (s) { clock = s; },
    start: startMatch,
    scene: applyScene
  };
})();
