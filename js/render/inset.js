### `js/sim/projectiles.js`
```javascript
/* ============================================================
   sim/projectiles.js — firing, recoil, spread, bullet travel,
   collisions, particles & transient hit effects
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp, normalize3, segmentIntersectsAABB } = ST.math;
  const P = ST.SIM_PHYSICS;
  const DONE_LINGER = 0.30;

  function attemptFireShot() {
    const state = ST.state;
    const isSR = state.weapon === 'SR';

    if (state.swapTimer > 0) return;

    if (state.reloadTimer > 0) {
      if (state.ammo[state.weapon] > 0) {
        state.reloadTimer = 0;
        state.reloadDuration = 0;
      } else {
        ST.audio.playDryFire();
        return;
      }
    }

    if (state.ammo[state.weapon] <= 0) {
      ST.audio.playDryFire();
      ST.sim.startReload(true);
      return;
    }

    if (isSR && state.boltCooldown > 0) return;
    if (!isSR && state.arCooldown > 0) return;

    const { muzzle, aimVec, muzzleBlocked } = ST.sim.computeAimAndBlockage();
    const speed = isSR ? P.muzzleSpeedSR : P.arSpeed;

    const hipSpread = isSR ? 0.028 : (0.014 + state.recoil.bloom * 0.022);
    const movePenalty = state.player.movingSpeed > 0.3 ? (isSR ? 0.014 : 0.008) : 0;
    const adsClean = clamp((state.scopeLerp - 0.15) / 0.65, 0, 1);
    const spread = (hipSpread + movePenalty) * (1 - adsClean);

    let dir = { ...aimVec };
    if (spread > 1e-5) {
      dir = normalize3({
        x: dir.x + (Math.random() - 0.5) * spread,
        y: dir.y + (Math.random() - 0.5) * spread,
        z: dir.z
      });
    }

    state.ammo[state.weapon] = Math.max(0, state.ammo[state.weapon] - 1);
    state.muzzleFlashTimer = state.suppressor ? 0.03 : 0.12;
    ST.audio.playShot(isSR, state.suppressor);

    const stanceMult = (state.player.crouched ? 0.78 : 1.0) * (state.player.lean !== 0 ? 0.92 : 1.0);
    if (isSR) {
      state.recoil.pitchOffset += 0.024 * stanceMult;
      state.recoil.yawOffset += (Math.random() - 0.5) * 0.005 * stanceMult;
      state.recoil.visualKick = 1.0;
      state.player.pitch = clamp(state.player.pitch + 0.0015 * stanceMult, -0.42, 0.45);
      state.followThroughTimer = P.srFollowThrough;
      state.boltSoundPlayed = false;
      state.boltCooldown = state.ammo.SR > 0 ? P.srBoltCycle : P.srFollowThrough;
    } else {
      state.arCooldown = P.arFireRate;
      state.player.pitch = clamp(state.player.pitch + (0.0085 + state.recoil.bloom * 0.004) * stanceMult, -0.42, 0.45);
      state.player.yaw = clamp(state.player.yaw + (Math.random() - 0.5) * 0.0045 * stanceMult, -1.15, 1.15);
      state.recoil.pitchOffset += 0.008 * stanceMult;
      state.recoil.visualKick = 0.72;
      state.recoil.bloom = clamp(state.recoil.bloom + 0.16, 0, 1);
      if (state.ammo.AR <= 0) ST.sim.startReload(true);
    }

    if (state.stageIndex === 9 && isSR) {
      state.challengeStats.shots++;
      if (muzzleBlocked) state.challengeStats.coverBlockedShots++;
    }

    state.replayActive = false;
    ST.ui.syncReplayButton();
    ST.ui.updateHudStatus();

    const nearest = ST.sim.findNearestActiveTarget();
    state.projectiles.push({
      isSR, speed,
      pos: { ...muzzle },
      vel: { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed },
      muzzleStart: { ...muzzle }, aimDirStart: { ...dir },
      age: 0, done: false, doneAt: 0,
      trajectory: [{ t: 0, ...muzzle }],
      targetTrack: nearest ? [{ t: 0, x: nearest.x, y: nearest.yBase, z: nearest.z }] : [],
      trackedTargetId: nearest ? nearest.id : null,
      preScopeErr: state.stageMeta.lastPreScopeErrDeg,
      wasScoped: state.scopeLerp >= 0.55 || state.scoped,
      wasMoving: state.player.movingSpeed > 0.5
    });
  }

  function stepProjectiles(dt) {
    const state = ST.state;
    const subDt = 0.002;

    for (const p of state.projectiles) {
      if (p.done) continue;
      let rem = dt;
      while (rem > 0 && !p.done) {
        const step = Math.min(subDt, rem); rem -= step;
        const prev = { ...p.pos };
        p.vel.y -= P.gravity * step;
        p.pos.x += p.vel.x * step; p.pos.y += p.vel.y * step; p.pos.z += p.vel.z * step;
        p.age += step;
        if (p.trajectory.length < 400 && Math.floor(p.age / 0.012) > p.trajectory.length - 1) {
          p.trajectory.push({ t: p.age, ...p.pos });
          if (p.trackedTargetId) {
            const trk = state.targets.find(tt => tt.id === p.trackedTargetId);
            if (trk) p.targetTrack.push({ t: p.age, x: trk.x, y: trk.yBase, z: trk.z });
          }
        }
        for (const box of ST.COVER_BOXES) {
          const hit = segmentIntersectsAABB(prev, p.pos, box);
          if (hit) {
            p.done = true; p.doneAt = 0;
            spawnParticles(hit.point, '#b8c2cc', 10);
            ST.ui.finalizeShotOutcome(p, { hit: false, coverBlocked: true, boxName: box.name, point: hit.point });
            break;
          }
        }
        if (p.done) break;
        for (const t of state.targets) {
          if (t.eliminated) continue;
          const hitZone = ST.sim.checkTargetSegmentHit(prev, p.pos, t);
          if (hitZone) {
            p.done = true; p.doneAt = 0;
            t.hitFlash = 0.25;
            spawnParticles(hitZone.point, '#e85252', 12);
            ST.sim.applyDamageToTarget(p, t, hitZone);
            break;
          }
        }
        if (p.done) break;
        if (p.pos.y <= 0) {
          p.done = true; p.doneAt = 0;
          const gp = { x: p.pos.x, y: 0.02, z: p.pos.z };
          spawnParticles(gp, '#9a8c74', 8);
          ST.ui.finalizeShotOutcome(p, { hit: false, groundHit: true, point: gp });
        } else if (p.pos.z > 350 || p.age > 1.2) {
          p.done = true; p.doneAt = 0;
          ST.ui.finalizeShotOutcome(p, { hit: false, outOfRange: true, point: { ...p.pos } });
        }
      }
    }

    for (const p of state.projectiles) if (p.done) p.doneAt += dt;
    state.projectiles = state.projectiles.filter(p => !p.done || p.doneAt < DONE_LINGER);
  }

  function stepParticles(dt) {
    const state = ST.state;
    for (const pt of state.particles) {
      pt.vy -= 9.8 * dt;
      pt.x += pt.vx * dt;
      pt.y = Math.max(0, pt.y + pt.vy * dt);
      pt.z += pt.vz * dt;
      pt.life -= dt;
    }
    state.particles = state.particles.filter(pt => pt.life > 0);
  }

  function spawnParticles(pt, color, count) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const state = ST.state;
    for (let i = 0; i < count; i++) {
      state.particles.push({
        x: pt.x, y: pt.y, z: pt.z,
        vx: (Math.random() - 0.5) * 4,
        vy: 1 + Math.random() * 3.5,
        vz: (Math.random() - 0.5) * 4,
        color, life: 0.35 + Math.random() * 0.25
      });
    }
  }

  function spawnHitEffects(worldPoint, dmg, zone) {
    const state = ST.state;
    state.uiFx.push({ type: 'marker', zone, age: 0, ttl: 0.22 });
    state.uiFx.push({ type: 'dmg', world: { ...worldPoint }, val: dmg, zone, age: 0, ttl: 0.85 });
  }

  function stepHitEffects(dt) {
    const state = ST.state;
    for (const fx of state.uiFx) fx.age += dt;
    state.uiFx = state.uiFx.filter(fx => fx.age < fx.ttl);
  }

  ST.sim = ST.sim || {};
  ST.sim.attemptFireShot = attemptFireShot;
  ST.sim.stepProjectiles = stepProjectiles;
  ST.sim.stepParticles = stepParticles;
  ST.sim.spawnParticles = spawnParticles;
  ST.sim.spawnHitEffects = spawnHitEffects;
  ST.sim.stepHitEffects = stepHitEffects;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/sim/opponent.js`
```javascript
/* ============================================================
   sim/opponent.js — simulated enemy reaction & exposure model
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { segmentIntersectsAABB } = ST.math;

  function stepOpponent(dt) {
    const state = ST.state;
    const el = ST.el;

    if (!state.features.opponentFire) {
      el.pillExposure.classList.add('hidden-ctrl');
      el.pillHealth.classList.toggle('hidden-ctrl', !state.features.heal);
      return;
    }
    el.pillExposure.classList.remove('hidden-ctrl');
    el.pillHealth.classList.remove('hidden-ctrl');

    const enemy = state.targets.find(t => !t.eliminated && !t.knocked);
    if (!enemy) {
      state.opponent.exposureTimer = 0;
      state.opponent.alertText = 'CLEAR';
      ST.ui.updateHudStatus();
      return;
    }

    const basis = ST.sim.getCameraBasis();
    const enemyEye = { x: enemy.x, y: enemy.yBase + 1.55, z: enemy.z };
    const covered = ST.COVER_BOXES.some(box => segmentIntersectsAABB(enemyEye, basis.headPos, box));

    if (covered) {
      if (state.opponent.exposureTimer > 0.3 && state.stageIndex === 9) {
        state.challengeStats.exposures.push(state.opponent.exposureTimer);
      }
      state.opponent.exposureTimer = Math.max(0, state.opponent.exposureTimer - dt * 1.4);
      state.opponent.alertText = 'COVERED';
    } else {
      const bucket = `${Math.round(basis.headPos.x / 0.75)}_${state.player.crouched ? 'C' : 'S'}`;
      if (state.opponent.exposureTimer < 0.05 && state.opponent.lastPeekBucket === bucket) {
        state.opponent.repeatCount++;
      } else if (state.opponent.lastPeekBucket !== bucket && state.opponent.exposureTimer < 0.05) {
        state.opponent.repeatCount = 0;
        state.opponent.lastPeekBucket = bucket;
      }
      state.opponent.exposureTimer += dt * (state.opponent.repeatCount >= 1 ? 1.85 : 1.0);
      const lim = state.opponent.warnThreshold;
      if (state.opponent.exposureTimer < lim * 0.5) {
        state.opponent.alertText = state.opponent.repeatCount >= 1 ? 'PREDICTABLE PEEK!' : 'EXPOSED (Spotting)';
      } else if (state.opponent.exposureTimer < lim) {
        state.opponent.alertText = 'ENEMY AIMING!';
      } else {
        state.opponent.exposureTimer = 0;
        state.player.hp = Math.max(10, state.player.hp - 45);
        ST.ui.showFeedback('bad', 'Simulated Sniper Returned Fire!', state.opponent.repeatCount >= 1
          ? 'Re-peeking the exact same cover spot made you predictable. Relocate behind new cover and heal!'
          : 'You stayed exposed too long. Pre-aim behind cover, peek briefly, shoot, and duck back!');
      }
    }
    ST.ui.updateHudStatus();
  }

  ST.sim = ST.sim || {};
  ST.sim.stepOpponent = stepOpponent;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/lessons/stages-a-e.js`
```javascript
/* ============================================================
   lessons/stages-a-e.js — stages A..E (PC simulator + Phone gameplay)
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const makeTarget = (o) => ST.sim.makeTarget(o);
  const setDropDistance = (s, d) => ST.sim.setDropDistance(s, d);
  const addQuickBtn = (c, label, onClick, isActive) => ST.ui.addQuickBtn(c, label, onClick, isActive);

  const STAGES_A_TO_E = [
    {
      id: 'A', title: 'Basic Controls & Aiming',
      shortAction: 'Click range for Mouse Aim → Right-Click (F) to Scope → Left-Click (Space) to Fire at 75m target.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMode = 'tap'; s.scopeMag = 4; s.scoped = false;
        s.suppressor = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: -0.2, z: 75, mode: 'stationary', scale: 1.22, helmet: 0, vest: 0, label: 'Beginner Target (75m)' })];
      },
      guideHtml: () => `
        <div class="guide-block pc-box">
          <div class="tag-row"><span class="ep-tag ep-sim">🖥️ PC Simulator Controls</span></div>
          <h3>How to Operate This Trainer on PC</h3>
          <ul>
            <li><strong>Aim:</strong> Click anywhere on the open range to lock your mouse cursor, then move your mouse (or press <strong>M</strong> to switch to Click &amp; Drag). Press <strong>Esc</strong> anytime to free your cursor.</li>
            <li><strong>Move Feet:</strong> <strong>W / A / S / D</strong> walks without turning your aim.</li>
            <li><strong>Scope (ADS):</strong> <strong>Right-Click</strong> or <strong>F</strong>.</li>
            <li><strong>Fire &amp; Reload:</strong> <strong>Left-Click</strong> or <strong>Space</strong> to shoot; <strong>R</strong> reloads your 5-round magazine.</li>
          </ul>
        </div>
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">📱 Phone Gameplay (PUBG Mobile)</span><span class="ep-tag ep-beginner">Definitions</span></div>
          <h3>Normal Crosshair, Camera vs. Feet, and ADS</h3>
          <ul>
            <li><strong>Left Thumb (Virtual Joystick):</strong> Moves your character left/right/forward without rotating your view.</li>
            <li><strong>Right Thumb (Camera Drag):</strong> Swiping the open right side of your phone screen aims your crosshair.</li>
            <li><strong>Normal Crosshair vs. Scoped Reticle:</strong> Unscoped hipfire uses wide bars and sprays with inaccuracy. <strong>ADS (Aim Down Sights)</strong> opens your scope to show the crisp <strong>reticle</strong> inside zoomed glass.</li>
            <li><strong>Bolt-Action Rifle:</strong> Fires one heavy bullet, pauses briefly so you can watch the hit, then cycles the bolt before the next shot.</li>
          </ul>
        </div>`
    },
    {
      id: 'B', title: 'Crosshair Placement Before Scoping',
      shortAction: 'Click Spawn Off-Angle → compare scoping immediately vs aligning normal crosshair first.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: -0.38, pitch: 0.015, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: -1.5, z: 110, mode: 'stationary', helmet: 1, vest: 1, label: 'Target (110m)' })];
        s.stageMeta = { lastPreScopeErrDeg: null };
      },
      quickControls(s, c) {
        addQuickBtn(c, 'Spawn Off-Angle Trial', () => {
          s.scoped = false;
          s.player.yaw = (Math.random() < 0.5 ? -1 : 1) * (0.33 + Math.random() * 0.14);
          s.player.pitch = (Math.random() - 0.5) * 0.03;
          ST.ui.showFeedback('warn', 'Off-Angle Trial Ready', 'Notice how far away you are looking. Align your normal crosshair BEFORE opening your scope!');
        });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (Zendex)</span><span class="ep-tag ep-verified">📱 Phone Gameplay</span></div>
          <h3>Pre-Align Before Opening Your Scope</h3>
          <p>An <strong>8x scope</strong> narrows your field of view dramatically. On a phone touchscreen, opening your scope while looking 20° off-target forces a slow, awkward thumb drag across zoomed glass just to find the enemy.</p>
          <p><strong>Zendex's beginner rule:</strong> Sweep your normal unscoped crosshair near the enemy with your right thumb <em>first</em>, then tap <strong>SCOPE</strong>. Your reticle opens right next to them and needs only a tiny fingertip adjustment.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Practice Drill on PC</h3>
          <p>Click <strong>Spawn Off-Angle Trial</strong>, then compare pressing <strong>Right-Click (F)</strong> immediately versus aiming your normal crosshair onto the 110m target first. Watch the reported <strong>pre-scope angle error</strong>.</p>
        </div>`
    },
    {
      id: 'C', title: 'Sensitivity & Calibration',
      shortAction: 'Snap Left ↔ Right targets while comparing Low 18%, Mid 60%, and High 185% sensitivity.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = true; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [
          makeTarget({ id: 'tL', x: 10.5,  z: 100, mode: 'stationary', helmet: 1, vest: 1, label: 'Left (100m)' }),
          makeTarget({ id: 'tR', x: -10.5, z: 100, mode: 'stationary', helmet: 1, vest: 1, label: 'Right (100m)' })
        ];
      },
      quickControls(s, c) {
        addQuickBtn(c, 'Low 18%', () => { s.scopeSens = 0.18; ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls(); }, s.scopeSens <= 0.25);
        addQuickBtn(c, 'Mid 60%', () => { s.scopeSens = 0.60; ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls(); }, s.scopeSens > 0.25 && s.scopeSens < 1.3);
        addQuickBtn(c, 'High 185%', () => { s.scopeSens = 1.85; ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls(); }, s.scopeSens >= 1.3);
        const lbl = document.createElement('span');
        lbl.className = 'qc-label';
        lbl.textContent = `${Math.round(s.scopeSens * 100)}%`;
        const rng = document.createElement('input');
        rng.type = 'range'; rng.min = '10'; rng.max = '220'; rng.step = '5';
        rng.value = String(Math.round(s.scopeSens * 100)); rng.className = 'qc-range';
        rng.addEventListener('input', () => {
          s.scopeSens = Number(rng.value) / 100;
          lbl.textContent = `${rng.value}%`;
          ST.ui.saveLayoutAndPrefs();
        });
        rng.addEventListener('change', () => { ST.ui.renderQuickControls(); });
        c.append(lbl, rng);
        addQuickBtn(c, s.gyroMode === 'off' ? 'Gyro: Off' : `Gyro: ${s.gyroMode}`, () => ST.input.toggleGyroCycle());
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">📱 Phone Sensitivity Categories</span><span class="ep-tag ep-beginner">Calibration Process</span></div>
          <h3>Camera vs. ADS vs. Gyroscope on Phone</h3>
          <ul>
            <li><strong>Camera Sensitivity:</strong> Right-thumb swipe speed when aiming <em>without</em> pressing Fire.</li>
            <li><strong>ADS Sensitivity:</strong> Drag speed <em>while holding Fire</em> (used during AR sprays or while holding Release-mode Fire).</li>
            <li><strong>Gyroscope Sensitivity:</strong> Tilting your phone to aim (<em>Off</em>, <em>Scope On</em>, or <em>Always On</em>).</li>
          </ul>
          <p><strong>No universal "best" preset:</strong> Phone screen sizes and thumb reach differ. Calibrate on your actual phone in Training Grounds instead of copying random codes.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Feel the Principle on PC</h3>
          <ol>
            <li>Try <strong>Low 18%</strong>: wide mouse sweeps barely reach across to the other target.</li>
            <li>Try <strong>High 185%</strong>: tiny nudges overshoot right past the head.</li>
            <li>Find a comfortable middle ground, then repeat this Left ↔ Right flick drill on your phone screen!</li>
          </ol>
        </div>`
    },
    {
      id: 'D', title: 'Tap vs. Release Firing',
      shortAction: 'Compare Tap vs Release. In Release: HOLD Left-Click (Space) to scope & aim, RELEASE to shoot.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'release'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: true, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: -1.6, z: 110, mode: 'stationary', helmet: 1, vest: 1, label: 'Target (110m)' })];
      },
      quickControls(s, c) {
        addQuickBtn(c, 'Tap Mode', () => { s.fireMode = 'tap'; s.releaseArmed = false; s.scoped = false; ST.ui.saveLayoutAndPrefs(); ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); }, s.fireMode === 'tap');
        addQuickBtn(c, 'Release Mode', () => { s.fireMode = 'release'; s.releaseArmed = false; s.scoped = false; ST.ui.saveLayoutAndPrefs(); ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); }, s.fireMode === 'release');
        addQuickBtn(c, `Scope: ${s.scopeMode.toUpperCase()}`, () => {
          const order = ['tap', 'hold', 'mixed'];
          s.scopeMode = order[(order.indexOf(s.scopeMode) + 1) % order.length];
          ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls();
        });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">📱 Phone Settings Split</span><span class="ep-tag ep-creator">Creator Advice (Zendex)</span></div>
          <h3>Scope Mode vs. Bolt-Action Firing Mode</h3>
          <p>In PUBG Mobile, <strong>Scope Mode</strong> (<em>Tap / Hold / Mixed</em>) and <strong>Bolt-Action Firing Mode</strong> (<em>Tap / Release</em>) are separate settings.</p>
          <ul>
            <li><strong>Tap Mode:</strong> Open scope separately, settle reticle, tap Fire. Easiest for calm beginner shots.</li>
            <li><strong>Release Mode:</strong> Press &amp; hold your phone's Fire button to open scope automatically, drag onto the head, and lift your thumb/finger to shoot.</li>
          </ul>
          <p><strong>Quickscoping</strong> (fast hold-and-release snaps) is an optional later skill—master calm accuracy first.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Release Mode on PC &amp; Cancelling</h3>
          <p>Hold <strong>Left-Click</strong> (or <strong>Space</strong>) to arm and scope, aim with Mouse, and release to fire. Press <strong>Right-Click</strong>, <strong>X</strong>, or <strong>V</strong> (weapon switch) to cancel without shooting. (The on-screen <em>✕ CANCEL SHOT</em> button is a simulator convenience; on a phone, players switch weapons or hit the opposite trigger/cancel zone.)</p>
        </div>`
    },
    {
      id: 'E', title: 'Distance & Bullet Drop',
      shortAction: 'Pick 300m → shoot dead-center → see bullet drop low → aim higher & watch Replay (T).',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP';
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: true };
        setDropDistance(s, 300);
      },
      quickControls(s, c) {
        [80, 150, 225, 300].forEach(d => {
          addQuickBtn(c, `${d}m`, () => { setDropDistance(s, d); ST.ui.renderQuickControls(); }, Math.round(s.targets[0].z) === d);
        });
        addQuickBtn(c, `${s.scopeMag}x`, () => { s.scopeMag = s.scopeMag === 8 ? 4 : 8; ST.ui.renderQuickControls(); });
        addQuickBtn(c, s.showInset ? 'Inset: On' : 'Inset: Off', () => { s.showInset = !s.showInset; ST.ui.updateInsetVisibility(); ST.ui.renderQuickControls(); }, s.showInset);
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Verified Principle</span><span class="ep-tag ep-creator">Zendex &amp; Bushka</span><span class="ep-tag ep-sim">Illustrative Ballistics</span></div>
          <h3>Bullet Travel Time &amp; Gravity Drop</h3>
          <p>Projectiles take time to travel downrange while gravity pulls them downward. At <strong>80 m</strong> drop is tiny, whereas at <strong>300 m</strong> aiming straight at the head hits below the target.</p>
          <ul>
            <li><strong>Step 1:</strong> Set distance to <strong>300 m</strong>, aim dead-center, fire, and inspect the <strong>Drop Inset</strong> or press <strong>T</strong> for slow-motion <strong>Replay</strong>.</li>
            <li><strong>Step 2:</strong> Aim upward above the head using the scope's lower dots as visual references, then fire again.</li>
            <li><strong>Caution on Scope Dots:</strong> Markings are references, <em>not</em> fixed distance guarantees across different rifles, <strong>4x vs 8x</strong> zoom, or uphill/downhill angles (Bushka).</li>
          </ul>
          <div class="math-box" data-math="drop"></div>
        </div>`
    }
  ];

  ST.__stagesAtoE = STAGES_A_TO_E;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/lessons/stages-f-j.js`
```javascript
/* ============================================================
   lessons/stages-f-j.js — stages F..J (PC simulator + Phone gameplay)
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const makeTarget = (o) => ST.sim.makeTarget(o);
  const setMovingPattern = (s, p) => ST.sim.setMovingPattern(s, p);
  const addQuickBtn = (c, label, onClick, isActive) => ST.ui.addQuickBtn(c, label, onClick, isActive);

  const STAGES_F_TO_J = [
    {
      id: 'F', title: 'Moving Targets & Leading',
      shortAction: 'Click ▶ Start (P) → lead ahead of where runner WILL be when bullet arrives → check Replay (T).',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP';
        s.showInset = true; s.insetMode = 'top'; s.targetRunning = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: true };
        setMovingPattern(s, 'sideways');
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause (P)' : '▶ Start (P)', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        [['sideways', 'Sideways'], ['toward', 'Toward/Away'], ['patrol', 'Patrol'], ['random', 'Zig-Zag']].forEach(([k, lbl]) => {
          addQuickBtn(c, lbl, () => { setMovingPattern(s, k); s.targetRunning = true; ST.ui.renderQuickControls(); }, s.stageMeta.pattern === k);
        });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (Bushka &amp; Zendex)</span><span class="ep-tag ep-sim">Simplified Lead Model</span></div>
          <h3>Leading Moving Targets</h3>
          <p><strong>Leading</strong> means aiming where a moving enemy <em>will be</em> when your round arrives—not where they stood when you shot.</p>
          <ul>
            <li><strong>Sideways &amp; Patrols:</strong> Steady sideways movement lets you hold a clean lead ahead of their chest/head.</li>
            <li><strong>Toward / Away:</strong> Very little sideways motion across your sightline—almost no horizontal lead needed!</li>
            <li><strong>Random Zig-Zag:</strong> Unpredictable turns punish early shots; wait for a straight line or pause (Zendex).</li>
          </ul>
          <p>In <strong>Replay (T)</strong> and the <strong>Lead Inset</strong>, the dashed box shows where the enemy stood at firing time versus where they arrived at bullet impact.</p>
          <div class="math-box" data-math="lead"></div>
        </div>`
    },
    {
      id: 'G', title: 'Cover, Peeking & Exposure',
      shortAction: 'Pre-aim behind cover → Peek (Q/E) or Stand (C) → fire fast → duck back BEFORE reaction timer fills.',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0.015, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: true, peek: true, weaponSwitch: false, heal: false, reload: true, opponentFire: true, insetAllowed: true };
        s.targets = [makeTarget({ id: 'eCov', x: -0.4, z: 140, mode: 'stationary', helmet: 2, vest: 2, label: 'Enemy Sniper (140m)' })];
        Object.assign(s.opponent, { exposureTimer: 0, lastPeekBucket: null, repeatCount: 0, alertText: 'COVERED' });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.viewMode === 'TPP' ? 'View: TPP' : 'View: FPP', () => { s.viewMode = s.viewMode === 'TPP' ? 'FPP' : 'TPP'; ST.ui.renderQuickControls(); });
        addQuickBtn(c, 'Reset Exposure', () => { s.player.hp = 100; s.opponent.exposureTimer = 0; s.opponent.repeatCount = 0; ST.ui.updateHudStatus(); });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (The Bushka)</span><span class="ep-tag ep-verified">📱 Phone Peek Habits</span></div>
          <h3>Prepare → Peek → Settle → Fire → Return</h3>
          <ul>
            <li><strong>Pre-align behind cover:</strong> Use TPP camera on your phone to line up near the target before leaning or stepping out, then duck back right after firing.</li>
            <li><strong>Never repeat the same angle:</strong> Re-peeking the exact same edge lets an enemy pre-aim your head—switch between the tall brick wall, low concrete wall (<strong>Crouch</strong>), and right rock.</li>
            <li><strong>TPP Camera vs. Rifle Muzzle:</strong> Your third-person camera sits behind your right shoulder, so you can see around cover even when your barrel is blocked (watch for <strong>⊗ BARREL BLOCKED BY COVER</strong>).</li>
          </ul>
          <p class="ep-tag ep-sim">Simulated Enemy Reaction Model: educational timing only, not exact PUBG bot/player behavior.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Simulator Controls (PC)</h3>
          <p>Use <strong>Q / E</strong> to Peek Left/Right, <strong>C</strong> to Crouch/Stand, <strong>W/A/S/D</strong> to step between cover, and <strong>R</strong> to reload behind cover.</p>
        </div>`
    },
    {
      id: 'H', title: 'Shot Selection & Follow-Up',
      shortAction: 'Hit the armored runner → press V (SR→AR) to spray-finish before they escape!',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 4; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'top';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: false, reload: true, opponentFire: false, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'tRun', x: 5, z: 95, mode: 'sideways', speed: 3.8, rangeX: 7, helmet: 2, vest: 2, squadMate: true, label: 'Lv.2 Armored Runner (95m)' }),
          makeTarget({ id: 'tL3',  x: -9, z: 120, mode: 'stationary', helmet: 3, vest: 2, label: 'Lv.3 Sniper (120m)' })
        ];
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause (P)' : '▶ Run (P)', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        addQuickBtn(c, 'Respawn', () => { ST.LESSONS[7].setup(s); ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Bushka &amp; Zendex</span><span class="ep-tag ep-sim">Illustrative Armor &amp; HP</span></div>
          <h3>Shot Selection, AR Follow-Ups &amp; Squad Knocks</h3>
          <ul>
            <li><strong>Headshot vs. Body Shot:</strong> Take headshots on stationary targets; take reliable body hits on fast strafers.</li>
            <li><strong>Armor &amp; Damage (Illustrative):</strong> Armor reduces damage—a Lv.2 Vest hit deals <strong>55 dmg</strong> here, and even a bolt headshot against a full-HP Lv.3 Helmet leaves them alive on ~18 HP.</li>
            <li><strong>Weapon-Switch Follow-Up:</strong> On your phone, tap your AR slot right after a body hit instead of waiting for the slow bolt cycle ("first round starts at zero" — Bushka). On PC here, press <strong>V</strong>.</li>
            <li><strong>Squad Knock ≠ Kill:</strong> A knocked player drops and crawls toward cover for revive; without a safe push or finish, distant knocks are "empty calories."</li>
          </ul>
        </div>`
    },
    {
      id: 'I', title: 'Positioning & Awareness',
      shortAction: 'Spot skyline vs hill-blend targets, test Suppressor, Heal (H) behind cover before peeking!',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0.03, pitch: 0.012, crouched: false, lean: 0, hp: 62 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.suppressor = false; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'top';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: true, reload: true, opponentFire: true, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'tSky',  x: 11,  z: 165, yBase: 6.2, mode: 'stationary', helmet: 2, vest: 2, skyline: true, label: 'Skyline Target (165m)' }),
          makeTarget({ id: 'tCamo', x: -8.5, z: 135, yBase: 0,  mode: 'patrol', speed: 2.2, rangeX: 3.5, helmet: 2, vest: 2, camo: true, label: 'Hill-Blend Target (135m)' })
        ];
        Object.assign(s.opponent, { exposureTimer: 0, repeatCount: 0 });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.suppressor ? 'Suppressor: ON' : 'Suppressor: OFF', () => {
          s.suppressor = !s.suppressor;
          ST.ui.showFeedback('warn', s.suppressor ? 'Suppressor On' : 'Suppressor Off',
            s.suppressor
              ? 'Muzzle flash disappears, making you harder to spot—but tracers & hit indicators still reveal your general direction, so relocate!'
              : 'Bright muzzle flash helps distant snipers pinpoint your exact cover edge.');
          ST.ui.renderQuickControls();
        }, s.suppressor);
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (The Bushka)</span><span class="ep-tag ep-beginner">Awareness</span></div>
          <h3>Field Craft &amp; Smart Decisions</h3>
          <ul>
            <li><strong>Avoid skylines:</strong> The left ridge target silhouettes sharply against bright sky, while the right hillside target blends with terrain until it moves.</li>
            <li><strong>Suppressors don't make you invisible:</strong> Hiding flash helps, yet you still must relocate after firing.</li>
            <li><strong>Heal before challenging:</strong> You start hurt (<strong>62 HP</strong>). Press <strong>H</strong> (or tap <strong>+ HEAL</strong>) behind cover before peeking!</li>
            <li><strong>Push &amp; duel judgment:</strong> Avoid ego-peeking bad sniper duels and only push a knock when angles and cover are safe.</li>
          </ul>
        </div>`
    },
    {
      id: 'J', title: 'Combined Practical Challenge',
      shortAction: 'Clear all 4 threats combining pre-aim, drop, lead, cover peeks, reload (R), heal (H) & AR swap (V).',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: true, reload: true, opponentFire: true, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'c1', x: 10,   z: 120, mode: 'stationary', helmet: 2, vest: 2, label: 'Cover Sniper (120m)' }),
          makeTarget({ id: 'c2', x: -3,   z: 210, mode: 'sideways', speed: 5.2, rangeX: 9, helmet: 2, vest: 2, label: 'Sprint Runner (210m)' }),
          makeTarget({ id: 'c3', x: 1.5,  z: 280, mode: 'stationary', helmet: 2, vest: 2, label: 'Long Target (280m)' }),
          makeTarget({ id: 'c4', x: -11,  z: 95,  mode: 'patrol', speed: 3.4, rangeX: 4, helmet: 2, vest: 2, label: 'Flanker (95m)' })
        ];
        s.challengeStats = { shots: 0, hits: 0, headshots: 0, preScopeOffsets: [], exposures: [], coverBlockedShots: 0 };
        Object.assign(s.opponent, { exposureTimer: 0, repeatCount: 0 });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause (P)' : '▶ Resume (P)', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        addQuickBtn(c, `${s.scopeMag}x`, () => { s.scopeMag = s.scopeMag === 8 ? 4 : 8; ST.ui.renderQuickControls(); });
        addQuickBtn(c, s.showOverlays ? 'Overlays: ON' : 'Overlays: OFF', () => { s.showOverlays = !s.showOverlays; ST.ui.renderQuickControls(); }, s.showOverlays);
        addQuickBtn(c, 'Feedback Summary', () => ST.ui.showChallengeDiagnostic());
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-beginner">Synthesis Drill</span></div>
          <h3>Combined Range Challenge</h3>
          <p>Eliminate all 4 threats using any firing mode you prefer. Toggle <strong>Overlays: OFF</strong> for realistic unassisted practice, and click <strong>Feedback Summary</strong> anytime for habit diagnostics (pre-scope alignment, exposure duration, cover clearance, SR accuracy).</p>
        </div>`
    }
  ];

  ST.__stagesFtoJ = STAGES_F_TO_J;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/lessons/index.js`
```javascript
/* ============================================================
   lessons/index.js — combines stage parts into ST.LESSONS
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  ST.LESSONS = [...(ST.__stagesAtoE || []), ...(ST.__stagesFtoJ || [])];
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/ui/hud.js`
```javascript
/* ============================================================
   ui/hud.js — HUD layout application, status readouts,
   procedural Web Audio gun/hit synthesizer, persistence
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp } = ST.math;
  const state = ST.state, el = ST.el;

  /* ---------- Lightweight procedural Web Audio synthesizer ---------- */
  let audioCtx = null, noiseBuf = null;
  function ensureAudio() {
    if (state.muted || typeof window === 'undefined') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AC();
        const len = Math.floor(audioCtx.sampleRate * 0.25);
        noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      } catch { return null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTone(freq, endFreq, dur, type = 'triangle', gainVal = 0.10, delay = 0) {
    const ac = ensureAudio();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t); osc.stop(t + dur + 0.01);
  }

  function playNoise(cutoff, dur, gainVal) {
    const ac = ensureAudio();
    if (!ac || !noiseBuf) return;
    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ac.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, t);
    const g = ac.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt).connect(g).connect(ac.destination);
    src.start(t); src.stop(t + dur + 0.01);
  }

  ST.audio = {
    unlock: ensureAudio,
    playShot(isSR, suppressed) {
      if (suppressed) {
        playNoise(isSR ? 1400 : 1900, isSR ? 0.09 : 0.06, isSR ? 0.14 : 0.09);
        playTone(isSR ? 220 : 280, 65, 0.08, 'sine', 0.12);
      } else {
        playNoise(isSR ? 3400 : 4200, isSR ? 0.18 : 0.09, isSR ? 0.24 : 0.14);
        playTone(isSR ? 160 : 240, 42, isSR ? 0.14 : 0.07, 'sawtooth', isSR ? 0.16 : 0.09);
      }
    },
    playBolt() {
      playTone(620, 420, 0.045, 'square', 0.04, 0.0);
      playTone(840, 980, 0.045, 'triangle', 0.05, 0.28);
    },
    playReloadStart() { playTone(380, 210, 0.06, 'triangle', 0.06); },
    playReloadDone()  { playTone(520, 780, 0.07, 'triangle', 0.08); },
    playSwap()        { playTone(300, 440, 0.05, 'sine', 0.05); },
    playDryFire()     { playTone(900, 500, 0.03, 'square', 0.05); },
    playHit(zone) {
      if (zone === 'HEAD') {
        playTone(1480, 1820, 0.09, 'sine', 0.11, 0);
        playTone(2150, 2400, 0.08, 'triangle', 0.08, 0.02);
      } else {
        playTone(680, 320, 0.06, 'triangle', 0.09);
      }
    }
  };

  /* ---------- Persistence ---------- */
  function saveLayoutAndPrefs() {
    ST.storage.safeSave(ST.STORAGE_KEY_LAYOUT, state.layout);
    ST.storage.safeSave(ST.STORAGE_KEY_PREFS, {
      scopeMode: state.scopeMode, fireMode: state.fireMode, leanMode: state.leanMode,
      peekOpensScope: state.peekOpensScope, camRotWhileAds: state.camRotWhileAds, camRotWhileLean: state.camRotWhileLean,
      scopeSens: state.scopeSens, cameraSens: state.cameraSens, adsSens: state.adsSens,
      gyroSens: state.gyroSens, activePreset: state.activePreset,
      muted: state.muted, pcAimMode: state.pcAimMode, phoneHudMode: state.phoneHudMode
    });
  }

  /* ---------- HUD Layout & Visibility ---------- */
  function applyHudLayout() {
    const rect = el.playSurface.getBoundingClientRect();
    const W = Math.max(300, rect.width), H = Math.max(200, rect.height);
    Object.entries(ST.CTRL_ELS).forEach(([id, node]) => {
      const cfg = state.layout[id];
      if (!cfg) return;
      const px = Math.max(id === 'joyMove' ? 76 : 44, Math.round(cfg.size));
      const half = px / 2;
      const x = clamp((cfg.xPct / 100) * W, half + 8, W - half - 8);
      const y = clamp((cfg.yPct / 100) * H, half + 40, H - half - 8);
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
      node.style.width = `${px}px`;
      node.style.height = `${px}px`;
      node.style.opacity = String(cfg.opacity);

      let enabled = true;
      if (!state.hudEditing) {
        if (id === 'btnCrouch' && !state.features.crouch) enabled = false;
        if ((id === 'btnPeekLeft' || id === 'btnPeekRight') && !state.features.peek) enabled = false;
        if (id === 'btnWeapon' && !state.features.weaponSwitch) enabled = false;
        if (id === 'btnHeal' && !state.features.heal) enabled = false;
        if (id === 'btnReload' && state.features.reload === false) enabled = false;
      }
      node.classList.toggle('hidden-ctrl', !(cfg.visible && enabled));
      node.classList.toggle('editing-selected', state.hudEditing && state.selectedCtrlId === id);
    });

    el.hudLayer.classList.remove('phone-hud-dim', 'phone-hud-off');
    if (!state.hudEditing) {
      if (state.phoneHudMode === 'dim') el.hudLayer.classList.add('phone-hud-dim');
      else if (state.phoneHudMode === 'off') el.hudLayer.classList.add('phone-hud-off');
    }

    el.btnCancelRelease.classList.toggle('hidden-ctrl', !state.releaseArmed || state.hudEditing);
    el.btnRecenterGyro.classList.toggle('hidden-ctrl', state.gyroMode === 'off' || state.hudEditing);
  }

  function selectEditorControl(id) {
    state.selectedCtrlId = id;
    const cfg = state.layout[id];
    const base = ST.PRESET_LAYOUTS.twoThumb[id].size;
    el.edSize.value = (cfg.size / base).toFixed(2);
    el.edOpacity.value = cfg.opacity.toFixed(2);
    el.edSelectedLabel.textContent = ST.BUTTON_ROLES[id] || id;
    el.edToggleLeftFire.textContent = `Left Fire: ${state.layout.btnFireLeft.visible ? 'On' : 'Off'}`;
    applyHudLayout();
  }

  function updateHudStatus() {
    const w = state.weapon;
    const curAmmo = state.ammo[w];
    const maxAmmo = state.maxAmmo[w];

    el.txtWeapon.textContent = w === 'SR' ? `Bolt Rifle (${state.scopeMag}x)` : 'Auto AR (4x)';
    el.txtAmmo.textContent = `${curAmmo}/${maxAmmo}`;
    el.txtAmmo.className = 'pill-ammo' + (curAmmo === 0 ? ' empty' : (curAmmo <= (w === 'SR' ? 1 : 6) ? ' low' : ''));

    let tag = state.releaseArmed ? 'ARMED' : (w === 'SR' ? state.fireMode.toUpperCase() : 'AUTO');
    let tagColor = state.releaseArmed ? 'var(--good)' : 'var(--accent)';
    if (state.reloadTimer > 0) {
      tag = `RELOAD ${state.reloadTimer.toFixed(1)}s`;
      tagColor = 'var(--info)';
      const pct = clamp(1 - state.reloadTimer / Math.max(0.1, state.reloadDuration), 0, 1) * 100;
      el.gunProgressWrap.classList.remove('hidden-ctrl');
      el.gunProgressFill.style.width = `${pct.toFixed(1)}%`;
      el.gunProgressFill.style.background = 'var(--info)';
    } else if (w === 'SR' && state.boltCooldown > 0) {
      tag = 'BOLT';
      tagColor = 'var(--warn)';
      const pct = clamp(1 - state.boltCooldown / ST.SIM_PHYSICS.srBoltCycle, 0, 1) * 100;
      el.gunProgressWrap.classList.remove('hidden-ctrl');
      el.gunProgressFill.style.width = `${pct.toFixed(1)}%`;
      el.gunProgressFill.style.background = 'var(--accent)';
    } else {
      el.gunProgressWrap.classList.add('hidden-ctrl');
    }
    el.txtModeTag.textContent = tag;
    el.txtModeTag.style.color = tagColor;

    // PC Mouse Lock status pill
    if (el.pillPcAim && el.txtPcAim) {
      el.pillPcAim.classList.toggle('locked', state.pointerLocked);
      if (state.pointerLocked) {
        el.txtPcAim.textContent = '🖥️ Mouse Aim LOCKED · LMB Fire · RMB Scope · Esc Cursor';
      } else if (state.pcAimMode === 'lock') {
        el.txtPcAim.textContent = '🖥️ Click open range for Mouse Aim (Esc unlocks cursor)';
      } else {
        el.txtPcAim.textContent = '🖥️ Drag Aim Mode · Click Phone HUD or drag range (M: Lock)';
      }
    }

    el.btnFireRight.classList.toggle('armed', state.releaseArmed);
    el.btnFireLeft.classList.toggle('armed', state.releaseArmed);
    el.btnScope.classList.toggle('is-active', state.scoped);
    el.lblScope.textContent = state.scoped ? `${state.scopeMag}x ON` : 'SCOPE';
    el.btnCrouch.classList.toggle('is-active', state.player.crouched);
    el.btnReload.classList.toggle('is-reloading', state.reloadTimer > 0);
    el.lblReload.textContent = state.reloadTimer > 0 ? `${state.reloadTimer.toFixed(1)}s` : 'RELOAD';
    el.btnPeekLeft.classList.toggle('is-active', state.player.lean === -1);
    el.btnPeekRight.classList.toggle('is-active', state.player.lean === 1);
    el.lblWeapon.textContent = w === 'SR' ? 'SR → AR' : 'AR → SR';

    el.hpFill.style.width = `${state.player.hp}%`;
    el.hpFill.style.background = state.player.hp > 55
      ? 'linear-gradient(180deg,#55dd9d,#2fae74)'
      : (state.player.hp > 25 ? 'linear-gradient(180deg,#f0a95c,#d0762e)' : 'linear-gradient(180deg,#ef6e6a,#c93b38)');
    el.txtHp.textContent = String(Math.round(state.player.hp));
    el.txtExposure.textContent = state.opponent.alertText;
    el.txtExposure.style.color = (state.opponent.alertText === 'COVERED' || state.opponent.alertText === 'CLEAR')
      ? 'var(--good)'
      : (state.opponent.alertText === 'ENEMY AIMING!' || state.opponent.alertText === 'PREDICTABLE PEEK!' ? 'var(--bad)' : 'var(--warn)');
  }

  function updatePcHints() {
    if (!el.pcKeyStrip) return;
    const f = state.features;
    const items = [
      ['Mouse', 'Aim'],
      ['LMB / Space', state.fireMode === 'release' ? 'Hold→Release' : 'Fire'],
      ['RMB / F', 'Scope'],
      ['WASD', 'Move'],
      ['R', 'Reload']
    ];
    if (f.crouch) items.push(['C', 'Crouch']);
    if (f.peek) items.push(['Q / E', 'Peek']);
    if (f.weaponSwitch) items.push(['V', 'SR↔AR']);
    if (f.heal) items.push(['H', 'Heal']);
    if (state.lastShotReplay) items.push(['T', 'Replay']);
    el.pcKeyStrip.innerHTML = `<span class="pc-tag">🖥️ PC Controls:</span>` +
      items.map(([k, lbl]) => `<span class="kchip"><kbd>${k}</kbd>${lbl}</span>`).join('');
  }

  function syncTopbarControls() {
    if (el.btnAimMode) {
      el.btnAimMode.textContent = state.pcAimMode === 'lock' ? 'Mouse: Lock' : 'Mouse: Drag';
      el.btnAimMode.classList.toggle('active', state.pcAimMode === 'lock');
    }
    if (el.btnPhoneHud) {
      const lbl = state.phoneHudMode === 'on' ? 'Phone HUD: On' : (state.phoneHudMode === 'dim' ? 'Phone HUD: Dim' : 'Phone HUD: Off');
      el.btnPhoneHud.textContent = lbl;
      el.btnPhoneHud.classList.toggle('active', state.phoneHudMode !== 'off');
    }
    if (el.btnMute) {
      el.btnMute.textContent = state.muted ? '🔇' : '🔊';
      el.btnMute.classList.toggle('active', !state.muted);
    }
  }

  function updateInsetVisibility() {
    el.insetPanel.classList.toggle('visible', state.showInset && state.features.insetAllowed);
    el.tabSide.classList.toggle('active', state.insetMode === 'side');
    el.tabTop.classList.toggle('active', state.insetMode === 'top');
  }

  ST.ui = ST.ui || {};
  ST.ui.saveLayoutAndPrefs = saveLayoutAndPrefs;
  ST.ui.applyHudLayout = applyHudLayout;
  ST.ui.selectEditorControl = selectEditorControl;
  ST.ui.updateHudStatus = updateHudStatus;
  ST.ui.updatePcHints = updatePcHints;
  ST.ui.syncTopbarControls = syncTopbarControls;
  ST.ui.updateInsetVisibility = updateInsetVisibility;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/ui/quick-controls.js`
```javascript
/* ============================================================
   ui/quick-controls.js — per-stage quick control chips
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function addQuickBtn(container, label, onClick, isActive = false) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `qc-chip${isActive ? ' active' : ''}`;
    b.textContent = label;
    b.addEventListener('click', (ev) => {
      if (ev.detail > 0) b.blur(); // prevent Space from re-clicking this chip
      onClick(ev);
    });
    container.appendChild(b);
  }

  function renderQuickControls() {
    el.stageQuickControls.innerHTML = '';
    const lesson = ST.LESSONS[state.stageIndex];
    if (lesson.quickControls) lesson.quickControls(state, el.stageQuickControls);
  }

  ST.ui = ST.ui || {};
  ST.ui.addQuickBtn = addQuickBtn;
  ST.ui.renderQuickControls = renderQuickControls;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/ui/feedback.js`
```javascript
/* ============================================================
   ui/feedback.js — shot diagnosis, camera-relative miss check,
   pedagogical messages, replay UI
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  const GLYPHS = { good: '✓', warn: '!', bad: '✕' };

  function showFeedback(kind, title, body, allowReplay = false) {
    el.feedbackBanner.className = `visible ${kind}`;
    el.fbTitle.className = `fb-title ${kind}`;
    el.fbTitle.textContent = title;
    el.fbBody.textContent = body;
    el.fbGlyph.textContent = GLYPHS[kind] || '';
    syncReplayButton(allowReplay);
  }

  function hideFeedback() { el.feedbackBanner.className = ''; }

  function syncReplayButton(allowReplay = false) {
    el.btnReplay.textContent = state.replayActive ? 'Stop (T)' : 'Replay (T)';
    el.btnReplay.style.display = (allowReplay && state.lastShotReplay) ? 'inline-flex' : 'none';
  }

  function finalizeShotOutcome(proj, outcome) {
    const trk = proj.targetTrack;
    let targetAtClosest = null, closestPt = outcome.point, bestDist = Infinity;
    if (trk.length) {
      for (const b of proj.trajectory) {
        const snap = trk.reduce((best, s) => Math.abs(s.t - b.t) < Math.abs(best.t - b.t) ? s : best, trk[0]);
        const d = Math.hypot(b.x - snap.x, b.z - snap.z);
        if (d < bestDist) { bestDist = d; targetAtClosest = snap; closestPt = b; }
      }
    }

    state.lastShotReplay = {
      duration: proj.age,
      muzzlePos: proj.muzzleStart,
      aimDir: proj.aimDirStart,
      trajectory: proj.trajectory,
      targetTrack: trk,
      targetAtFire: trk[0] || null,
      targetAtClosest: targetAtClosest || trk[trk.length - 1] || null,
      closestPoint: closestPt,
      outcome
    };
    state.replayTime = 0;
    ST.ui.updatePcHints();

    if (outcome.coverBlocked) {
      showFeedback('bad', 'Blocked by Cover',
        `Your shot hit the ${outcome.boxName}. In TPP your camera can see past cover while your rifle barrel stays behind it—step out, stand, or lean farther.`);
      return;
    }

    if (outcome.hit) {
      const t = outcome.target;
      let msg = `${outcome.zone} HIT (-${outcome.damage} HP).`;
      if (t.eliminated) msg = `${outcome.zone === 'HEAD' ? '✓ HEADSHOT ELIMINATION!' : '✓ TARGET ELIMINATED!'} (${outcome.damage} dmg)`;
      else if (t.knocked) msg = `✓ SQUAD KNOCK! Crawling toward cover—push safely or finish before teammate revives.`;
      else if (outcome.zone === 'HEAD' && t.helmet >= 3) msg = `✓ HEADSHOT on Lv.3 Helmet (-82 HP)! Target survived on ${t.hp} HP—press V (SR→AR) to finish!`;
      else msg = `✓ ${outcome.zone} HIT (-${outcome.damage} HP, ${t.hp} HP left). Press V (SR→AR) for a fast follow-up!`;

      if (state.stageIndex === 1 && proj.preScopeErr !== null && proj.preScopeErr !== undefined) {
        msg += ` Pre-scope offset was ${proj.preScopeErr.toFixed(1)}°.`;
      }
      showFeedback(t.eliminated || t.knocked ? 'good' : 'warn', outcome.zone === 'HEAD' ? 'Headshot Hit' : 'Target Hit', msg, true);
      return;
    }

    const reasons = [];
    if (!proj.wasScoped && proj.isSR) reasons.push('Fired unscoped (hipfire adds scatter—open Scope/ADS for sniper accuracy)');
    if (proj.wasMoving && proj.isSR) reasons.push('Walking while firing caused slight scope sway');

    if (targetAtClosest && closestPt) {
      const basis = ST.sim.getCameraBasis();
      // Shooter-relative horizontal offset: >0 means screen-right, <0 means screen-left
      const sideErr = (closestPt.x - targetAtClosest.x) * basis.right.x + (closestPt.z - targetAtClosest.z) * basis.right.z;
      const targetCenterY = targetAtClosest.y + 1.15;
      const dy = closestPt.y - targetCenterY;
      const targetMovedX = trk[0] ? (targetAtClosest.x - trk[0].x) : 0;

      if (Math.abs(targetMovedX) > 0.35 && Math.abs(closestPt.x - trk[0].x) < 0.65) {
        reasons.push(`Target moved ${Math.abs(targetMovedX).toFixed(1)}m during the ${proj.age.toFixed(2)}s flight—lead further ahead`);
      } else if (Math.abs(sideErr) > 0.28) {
        reasons.push(`Aim passed ${Math.abs(sideErr).toFixed(1)}m ${sideErr < 0 ? 'left' : 'right'} of target`);
      }
      if (dy < -0.35) {
        reasons.push(`Bullet dropped ${Math.abs(dy).toFixed(1)}m low at ${Math.round(targetAtClosest.z)}m—aim higher`);
      } else if (dy > 0.65) {
        reasons.push(`Shot passed ${dy.toFixed(1)}m high above target`);
      }
    }

    if (!reasons.length) reasons.push('Round missed wide of the target silhouette.');
    showFeedback('bad', 'Shot Missed', reasons.join('. ') + '.', true);
  }

  function showChallengeDiagnostic() {
    const c = state.challengeStats;
    const avgErr = c.preScopeOffsets.length
      ? (c.preScopeOffsets.reduce((a, b) => a + b, 0) / c.preScopeOffsets.length).toFixed(1) : 'N/A';
    const avgExp = c.exposures.length
      ? (c.exposures.reduce((a, b) => a + b, 0) / c.exposures.length).toFixed(1) : '0.0';
    const remaining = state.targets.filter(t => !t.eliminated).length;
    const notes = [];
    if (avgErr !== 'N/A' && Number(avgErr) > 10) notes.push(`Pre-scope crosshair offset averaged ${avgErr}°—align normal crosshair closer before ADS.`);
    else if (avgErr !== 'N/A') notes.push(`Great pre-scope alignment (${avgErr}° avg)!`);
    if (c.coverBlockedShots > 0) notes.push(`${c.coverBlockedShots} shot(s) hit cover due to TPP barrel clearance—lean/step clear before shooting.`);
    if (Number(avgExp) > 1.8) notes.push(`Average peek exposure was ${avgExp}s—try ducking back sooner after firing.`);
    if (!notes.length) notes.push('Solid disciplined peeks, clean pre-aiming, and accurate range compensation!');
    showFeedback(remaining === 0 ? 'good' : 'warn', `Drill Summary (${4 - remaining}/4 Cleared · ${c.hits}/${c.shots} SR Hits)`, notes.join(' '));
  }

  ST.ui = ST.ui || {};
  ST.ui.showFeedback = showFeedback;
  ST.ui.hideFeedback = hideFeedback;
  ST.ui.syncReplayButton = syncReplayButton;
  ST.ui.finalizeShotOutcome = finalizeShotOutcome;
  ST.ui.showChallengeDiagnostic = showChallengeDiagnostic;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/ui/sheet.js`
```javascript
/* ============================================================
   ui/sheet.js — side sheet: Phone lesson guide, PUBG Mobile
   phone settings, PC-vs-Phone clarity, math blocks
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function renderSheetContent() {
    if (state.sheetTab === 'lesson') {
      const lesson = ST.LESSONS[state.stageIndex];
      el.sheetBody.innerHTML = lesson.guideHtml() + `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-sim">Accuracy &amp; Disclaimer</span></div>
          <p>You operate this simulator using <strong>PC Mouse &amp; Keyboard</strong>, while every lesson teaches <strong>PUBG Mobile phone gameplay</strong>. Physics &amp; armor values are clearly labelled <strong>illustrative models</strong> and do not replicate PUBG Mobile's exact engine or patch stats.</p>
        </div>`;
      renderMathBlocks();
    } else {
      el.sheetBody.innerHTML = `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-sim">📱 Phone Settings Practice Model</span></div>
          <h3>Applying Settings on Your Phone (PUBG Mobile)</h3>
          <p>This website runs on your PC and cannot access your account or change PUBG Mobile's settings. Test how each option affects sniping here, then apply your chosen settings manually inside PUBG Mobile on your phone.</p>
          <table class="role-table">
            <thead><tr><th>Phone Input</th><th>Suggested Role (2-Thumb / 3-Finger)</th></tr></thead>
            <tbody>
              <tr><td>Left thumb</td><td>Movement stick (walk, strafe, step in/out of cover)</td></tr>
              <tr><td>Right thumb</td><td>Camera sweep, aim correction &amp; crouch/scope</td></tr>
              <tr><td>Optional left index</td><td>Separate Fire button (3-finger claw layout)</td></tr>
              <tr><td>Nearby accessible</td><td>Scope, Crouch, Peek Left/Right, Reload, Weapon Switch, Heal</td></tr>
            </tbody>
          </table>
          <p class="sheet-note">These are beginner-friendly starting layouts—not mandatory pro settings.</p>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">1</span>Bolt-Action Rifle Firing Mode (${state.fireMode.toUpperCase()})</h4>
          <p><strong>Tap vs. Release:</strong> Tap shoots immediately; Release holds to open scope and shoots when you lift your finger.</p>
          <p><strong>Phone advice:</strong> Start on <strong>Tap</strong> for calm, deliberate shots; try <strong>Release</strong> later for quick-scoping. Switching weapons cancels Release.</p>
          <div class="seg">
            <button class="mini-btn ${state.fireMode === 'tap' ? 'accent' : ''}" type="button" data-opt="fireMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.fireMode === 'release' ? 'accent' : ''}" type="button" data-opt="fireMode" data-val="release">Release</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">2</span>Scope Mode (${state.scopeMode.toUpperCase()})</h4>
          <p><strong>Tap / Hold / Mixed:</strong> Tap toggles scope on/off; Hold stays scoped only while pressed; Mixed taps to toggle and holds to temporarily scope.</p>
          <p><strong>Consequence:</strong> Hold feels fast with 3+ fingers on a phone, whereas Tap prevents thumb strain on 2-thumb layouts.</p>
          <div class="seg">
            <button class="mini-btn ${state.scopeMode === 'tap' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.scopeMode === 'hold' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="hold">Hold</button>
            <button class="mini-btn ${state.scopeMode === 'mixed' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="mixed">Mixed</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">3</span>Peek Controls &amp; Lean Mode (${state.leanMode.toUpperCase()})</h4>
          <p><strong>Peek &amp; Fire</strong> enables left/right lean buttons on your phone. <strong>Tap</strong> stays leaned while setting up shots; <strong>Hold</strong> auto-unleans when released so you duck back faster.</p>
          <div class="seg">
            <button class="mini-btn ${state.leanMode === 'tap' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.leanMode === 'hold' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="hold">Hold</button>
            <button class="mini-btn ${state.leanMode === 'mixed' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="mixed">Mixed</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">4</span>Peek &amp; Open Scope (${state.peekOpensScope ? 'ENABLED' : 'DISABLED'})</h4>
          <p>Automatically opens your scope whenever you press Lean. Convenient for quick 2-thumb peeks, though keeping it disabled lets you lean and check angles in TPP without zooming in.</p>
          <div class="seg">
            <button class="mini-btn ${state.peekOpensScope ? 'accent' : ''}" type="button" data-toggle="peekOpensScope">Toggle: ${state.peekOpensScope ? 'Enabled' : 'Disabled'}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">5</span>Camera Rotation While ADS / Leaning</h4>
          <p>On a phone, enabling this lets dragging your finger on the Scope or Lean button rotate aim. Disabling prevents accidental micro-jerks when pressing Scope or Lean with claw fingers.</p>
          <div class="seg">
            <button class="mini-btn ${state.camRotWhileAds ? 'accent' : ''}" type="button" data-toggle="camRotWhileAds">ADS Rot: ${state.camRotWhileAds ? 'On' : 'Off'}</button>
            <button class="mini-btn ${state.camRotWhileLean ? 'accent' : ''}" type="button" data-toggle="camRotWhileLean">Lean Rot: ${state.camRotWhileLean ? 'On' : 'Off'}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">6</span>Gyroscope (${state.gyroMode.toUpperCase()})</h4>
          <p><strong>Off / Scope On / Always On:</strong> On your phone, <em>Scope On</em> lets you make tiny tilt micro-adjustments only while scoped. (Unavailable on standard PCs.)</p>
          <div class="seg">
            <button class="mini-btn ${state.gyroMode !== 'off' ? 'accent' : ''}" type="button" data-action="cycleGyro">Gyro: ${state.gyroMode.toUpperCase()}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">7</span>Scope Sensitivity (${Math.round(state.scopeSens * 100)}%)</h4>
          <p>Lower values give steady precision at long range; higher values track closer runners faster. Calibrate on your phone in Training Grounds using the Stage 3 drill.</p>
          <input type="range" min="15" max="200" step="5" value="${Math.round(state.scopeSens * 100)}" class="qc-range" style="width:100%;" data-sens="scopeSens" />
        </div>`;
    }
  }

  function renderMathBlocks() {
    const blocks = el.sheetBody.querySelectorAll('.math-box');
    const targetDist = state.targets[0] ? Math.round(state.targets[0].z) : 180;
    blocks.forEach(box => {
      const kind = box.dataset.math;
      const B = ST.ballistics, P = ST.SIM_PHYSICS;
      let tex = '', fallback = '', note = '';
      if (kind === 'drop') {
        const tVal = B.flightTime(targetDist, P.muzzleSpeedSR).toFixed(2);
        const dropVal = B.dropDistance(targetDist, P.muzzleSpeedSR, P.gravity).toFixed(2);
        tex = `t = \\frac{d}{v_0} = \\frac{${targetDist}\\text{ m}}{600\\text{ m/s}} \\approx ${tVal}\\text{ s}, \\quad \\Delta y_{\\text{drop}} = \\frac{1}{2}g t^2 \\approx ${dropVal}\\text{ m}`;
        fallback = `<strong>Simplified Gravity Drop Formula:</strong><br/>Travel time <em>t = d / v<sub>0</sub> = ${targetDist} m / 600 m/s ≈ ${tVal} s</em><br/>Vertical drop <em>Δy = ½ · g · t² ≈ ${dropVal} m</em> (illustrative constant <em>g = 14 m/s²</em>, no drag).`;
        note = 'Variables: d = distance (m), v₀ = illustrative bullet speed (600 m/s), g = illustrative gravity (14 m/s², ignoring air drag).';
      } else if (kind === 'lead') {
        const spd = state.targets[0] ? state.targets[0].speed : 5.5;
        const tVal = B.flightTime(targetDist, P.muzzleSpeedSR).toFixed(2);
        const leadVal = B.leadDistance(spd, targetDist, P.muzzleSpeedSR).toFixed(2);
        tex = `t \\approx \\frac{${targetDist}\\text{ m}}{600\\text{ m/s}} = ${tVal}\\text{ s}, \\quad \\Delta x_{\\text{lead}} \\approx v_{\\perp} \\cdot t = ${spd.toFixed(1)}\\text{ m/s} \\cdot ${tVal}\\text{ s} \\approx ${leadVal}\\text{ m}`;
        fallback = `<strong>Simplified Lead Formula:</strong><br/>Travel time <em>t = d / v<sub>0</sub> ≈ ${tVal} s</em><br/>Horizontal lead <em>Δx = v<sub>⊥</sub> · t ≈ ${spd.toFixed(1)} m/s × ${tVal} s ≈ ${leadVal} m</em> ahead of runner.`;
        note = 'Variables: d = distance (m), v₀ = illustrative bullet speed (600 m/s), v⊥ = sideways target speed across sightline (m/s).';
      }
      if (kind) {
        let rendered = false;
        if (window.katex && typeof window.katex.render === 'function') {
          try {
            window.katex.render(tex, box, { displayMode: true, throwOnError: false });
            rendered = true;
          } catch { /* fallback */ }
        }
        if (!rendered) box.innerHTML = fallback;
        const noteEl = document.createElement('div');
        noteEl.className = 'math-note';
        noteEl.style.cssText = 'font-size:11px; color:#97a7ba; margin-top:4px;';
        noteEl.textContent = note;
        box.appendChild(noteEl);
      }
    });
  }

  function initSheetEvents() {
    el.sheetBody.addEventListener('click', (e) => {
      const optBtn = e.target.closest('[data-opt]');
      if (optBtn) {
        state[optBtn.dataset.opt] = optBtn.dataset.val;
        ST.ui.saveLayoutAndPrefs(); ST.ui.updateHudStatus(); ST.ui.updatePcHints(); ST.ui.renderQuickControls(); renderSheetContent();
        return;
      }
      const togBtn = e.target.closest('[data-toggle]');
      if (togBtn) {
        state[togBtn.dataset.toggle] = !state[togBtn.dataset.toggle];
        ST.ui.saveLayoutAndPrefs(); renderSheetContent();
        return;
      }
      const actBtn = e.target.closest('[data-action="cycleGyro"]');
      if (actBtn) ST.input.toggleGyroCycle();
    });
    el.sheetBody.addEventListener('input', (e) => {
      if (e.target.matches('[data-sens]')) {
        state[e.target.dataset.sens] = Number(e.target.value) / 100;
        ST.ui.saveLayoutAndPrefs();
        const card = e.target.closest('.setting-card');
        const h = card && card.querySelector('h4');
        if (h) {
          const label = h.childNodes[h.childNodes.length - 1];
          if (label && label.nodeType === 3) {
            label.textContent = label.textContent.replace(/(\d+)%/, `${e.target.value}%`);
          }
        }
      }
    });
  }

  ST.ui = ST.ui || {};
  ST.ui.renderSheetContent = renderSheetContent;
  ST.ui.renderMathBlocks = renderMathBlocks;
  ST.ui.initSheetEvents = initSheetEvents;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/ui/input.js`
```javascript
/* ============================================================
   ui/input.js — PC Pointer Lock FPS aiming, Click & Drag fallback,
   full PC keyboard controls, multi-touch HUD support & optional gyro
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp } = ST.math;
  const state = ST.state, el = ST.el;

  const activePointers = new Map();
  const joyVec = { x: 0, y: 0 };
  const kbVec = { x: 0, y: 0 };
  const kbKeys = new Set();
  const pressTimers = new Map();

  let pcMouseLeftHeld = false;
  let pcMouseRightHeld = false;
  let pcScopePressTime = 0;
  let spaceHeld = false;
  let ignoreNextLockMove = false;
  let lastWheelTime = 0;

  function getMoveVector() { return kbKeys.size ? kbVec : joyVec; }
  function isKeyboardMoving() { return kbKeys.has('w') || kbKeys.has('a') || kbKeys.has('s') || kbKeys.has('d'); }

  function clearAllPointers() {
    activePointers.clear();
    pcMouseLeftHeld = false;
    pcMouseRightHeld = false;
    spaceHeld = false;
    joyVec.x = 0; joyVec.y = 0;
    if (el.joyKnob) el.joyKnob.style.transform = 'translate(0px, 0px)';
    if (state.releaseArmed) {
      state.releaseArmed = false;
      if (state.fireMode === 'release') state.scoped = false;
    }
    ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
  }

  function exitPointerLockSafe() {
    if (document.pointerLockElement === el.playSurface && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch { /* ignore */ }
    }
  }

  document.addEventListener('pointerlockchange', () => {
    state.pointerLocked = (document.pointerLockElement === el.playSurface);
    ignoreNextLockMove = state.pointerLocked;
    if (!state.pointerLocked) {
      pcMouseLeftHeld = false;
      pcMouseRightHeld = false;
      if (state.releaseArmed && !spaceHeld) {
        state.releaseArmed = false;
        if (state.fireMode === 'release') state.scoped = false;
        ST.ui.applyHudLayout();
      }
    }
    ST.ui.updateHudStatus();
  });

  window.addEventListener('blur', clearAllPointers);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearAllPointers(); });
  window.addEventListener('orientationchange', () => { clearAllPointers(); setTimeout(ST.app.handleResize, 120); });
  el.playSurface.addEventListener('contextmenu', e => e.preventDefault());

  /* ---------- Pointer Lock FPS mouse handlers ---------- */
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== el.playSurface) return;
    if (ignoreNextLockMove) { ignoreNextLockMove = false; return; }
    const mx = e.movementX || 0, my = e.movementY || 0;
    if (Math.abs(mx) > 260 || Math.abs(my) > 260) return;
    const isAdsDrag = pcMouseLeftHeld || state.releaseArmed;
    rotateAimByPixels(mx, my, isAdsDrag);
  });

  window.addEventListener('mousedown', (e) => {
    ST.audio.unlock();
    if (document.pointerLockElement !== el.playSurface) return;
    if (e.button === 0) {
      pcMouseLeftHeld = true;
      pressFire(true, null);
    } else if (e.button === 2) {
      if (state.fireMode === 'release' && state.releaseArmed) {
        cancelReleaseShot(false);
        return;
      }
      pcScopePressTime = performance.now();
      pcMouseRightHeld = true;
      toggleScope(state.scopeMode === 'tap' ? !state.scoped : true);
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (document.pointerLockElement !== el.playSurface) return;
    if (e.button === 0) {
      pcMouseLeftHeld = false;
      releaseFire(false);
    } else if (e.button === 2) {
      pcMouseRightHeld = false;
      const held = performance.now() - pcScopePressTime;
      if (state.scopeMode === 'hold' || (state.scopeMode === 'mixed' && held >= 220)) {
        toggleScope(false);
      }
    }
  });

  el.playSurface.addEventListener('wheel', (e) => {
    if (state.weapon !== 'SR') return;
    if (!state.scoped && state.stageIndex !== 4 && state.stageIndex !== 9) return;
    e.preventDefault();
    const now = performance.now();
    if (now - lastWheelTime < 180) return;
    lastWheelTime = now;
    state.scopeMag = state.scopeMag === 8 ? 4 : 8;
    ST.ui.updateHudStatus();
    ST.ui.renderQuickControls();
  }, { passive: false });

  /* ---------- Surface & HUD Pointer Events ---------- */
  el.playSurface.addEventListener('pointerdown', (e) => {
    ST.audio.unlock();
    if (document.pointerLockElement === el.playSurface) return;
    if (e.target.closest('#sideSheet, #editorToolbar, #stageQuickControls, #feedbackBanner, #insetPanel, #threePanel')) return;

    const ctrlEl = e.target.closest('.hud-control');
    if (state.hudEditing) {
      if (ctrlEl && ctrlEl.dataset.ctrl) {
        e.preventDefault();
        ST.ui.selectEditorControl(ctrlEl.dataset.ctrl);
        try { ctrlEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        activePointers.set(e.pointerId, { role: 'editDrag', ctrlId: ctrlEl.dataset.ctrl, lastX: e.clientX, lastY: e.clientY });
      }
      return;
    }

    if (ctrlEl) { e.preventDefault(); handleControlDown(e, ctrlEl); return; }

    // Open range clicked on PC: enter Pointer Lock if Lock mode is enabled
    if (state.pcAimMode === 'lock' && e.pointerType === 'mouse' && e.button === 0 && el.playSurface.requestPointerLock) {
      try {
        const res = el.playSurface.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch { /* fallback to drag-aim below */ }
    }

    e.preventDefault();
    try { el.playSurface.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    activePointers.set(e.pointerId, { role: 'aim', lastX: e.clientX, lastY: e.clientY });
  });

  function handleControlDown(e, ctrlEl) {
    const id = ctrlEl.id;
    try { ctrlEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (id === 'joyMove') {
      activePointers.set(e.pointerId, { role: 'move', el: ctrlEl });
      updateJoystickFromPointer(e, ctrlEl);
      return;
    }
    if (id === 'btnCancelRelease') { cancelReleaseShot(); return; }
    if (id === 'btnRecenterGyro') {
      state.gyroBaseline = state.gyroLast ? { ...state.gyroLast } : null;
      ST.ui.showFeedback('good', 'Gyro Recentered', 'Current phone angle set as neutral.');
      return;
    }
    if (id === 'btnScope') {
      pressTimers.set(e.pointerId, performance.now());
      activePointers.set(e.pointerId, { role: 'scopeBtn', lastX: e.clientX, lastY: e.clientY });
      toggleScope(state.scopeMode === 'tap' ? !state.scoped : true);
      return;
    }
    if (id === 'btnCrouch') { state.player.crouched = !state.player.crouched; ST.ui.updateHudStatus(); return; }
    if (id === 'btnReload') { ST.sim.startReload(false); return; }
    if (id === 'btnPeekLeft' || id === 'btnPeekRight') {
      const targetLean = id === 'btnPeekLeft' ? -1 : 1;
      pressTimers.set(e.pointerId, performance.now());
      activePointers.set(e.pointerId, { role: 'leanBtn', targetLean, lastX: e.clientX, lastY: e.clientY });
      setLean(state.leanMode === 'tap' && state.player.lean === targetLean ? 0 : targetLean);
      return;
    }
    if (id === 'btnWeapon') { ST.sim.switchWeapon(); return; }
    if (id === 'btnHeal') { ST.sim.healPlayer(); return; }
    if (id === 'btnFireLeft' || id === 'btnFireRight') {
      pressFire(id === 'btnFireRight', e.pointerId);
    }
  }

  function pressFire(isRight = true, pointerId = null) {
    state.releaseUnscopeTimer = 0;
    if (state.weapon === 'AR') {
      if (pointerId !== null) activePointers.set(pointerId, { role: 'arFire', canRotate: isRight, lastX: 0, lastY: 0 });
      ST.sim.attemptFireShot();
      return;
    }
    if (state.fireMode === 'release') {
      if (state.reloadTimer > 0) {
        if (state.ammo.SR <= 0) { ST.audio.playDryFire(); return; }
        state.reloadTimer = 0; state.reloadDuration = 0;
      }
      if (state.ammo.SR <= 0) {
        ST.audio.playDryFire();
        ST.sim.startReload(true);
        return;
      }
      if (state.boltCooldown > 0) {
        ST.ui.showFeedback('warn', 'Cycling Bolt', 'Wait for bolt chambering before arming next shot.');
        return;
      }
      state.releaseArmed = true;
      toggleScope(true);
      if (pointerId !== null) {
        activePointers.set(pointerId, { role: 'releaseFire', canRotate: isRight || state.camRotWhileAds, lastX: 0, lastY: 0 });
      }
      ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
    } else {
      if (pointerId !== null) activePointers.set(pointerId, { role: 'tapFire', canRotate: isRight, lastX: 0, lastY: 0 });
      ST.sim.attemptFireShot();
    }
  }

  function releaseFire(isCancel = false) {
    if (!state.releaseArmed) return;
    if (isCancel) {
      state.releaseArmed = false; state.scoped = false;
      ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
      return;
    }
    state.releaseArmed = false;
    ST.ui.applyHudLayout();
    ST.sim.attemptFireShot();
    state.releaseUnscopeTimer = 0.36;
  }

  window.addEventListener('pointermove', (e) => {
    if (document.pointerLockElement === el.playSurface) return;
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) return;
    if (ptr.role === 'editDrag') {
      const rect = el.playSurface.getBoundingClientRect();
      const cfg = state.layout[ptr.ctrlId];
      cfg.xPct = clamp(cfg.xPct + ((e.clientX - ptr.lastX) / rect.width) * 100, 4, 96);
      cfg.yPct = clamp(cfg.yPct + ((e.clientY - ptr.lastY) / rect.height) * 100, 14, 92);
      ptr.lastX = e.clientX; ptr.lastY = e.clientY;
      ST.ui.applyHudLayout();
      return;
    }
    if (ptr.role === 'move') { updateJoystickFromPointer(e, ptr.el); return; }
    const dx = e.clientX - ptr.lastX, dy = e.clientY - ptr.lastY;
    ptr.lastX = e.clientX; ptr.lastY = e.clientY;
    if (ptr.role === 'aim') rotateAimByPixels(dx, dy, false);
    else if ((ptr.role === 'releaseFire' || ptr.role === 'arFire' || ptr.role === 'tapFire') && ptr.canRotate) rotateAimByPixels(dx, dy, true);
    else if (ptr.role === 'scopeBtn' && state.camRotWhileAds) rotateAimByPixels(dx, dy, false);
    else if (ptr.role === 'leanBtn' && state.camRotWhileLean) rotateAimByPixels(dx, dy, false);
  });

  function onPointerFinish(e, isCancel) {
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) return;
    activePointers.delete(e.pointerId);
    if (ptr.role === 'editDrag') { ST.ui.saveLayoutAndPrefs(); return; }
    if (ptr.role === 'move') {
      joyVec.x = 0; joyVec.y = 0;
      el.joyKnob.style.transform = 'translate(0px,0px)';
      return;
    }
    if (ptr.role === 'scopeBtn') {
      const held = performance.now() - (pressTimers.get(e.pointerId) || 0);
      pressTimers.delete(e.pointerId);
      if (state.scopeMode === 'hold' || (state.scopeMode === 'mixed' && held >= 220)) toggleScope(false);
      return;
    }
    if (ptr.role === 'leanBtn') {
      const held = performance.now() - (pressTimers.get(e.pointerId) || 0);
      pressTimers.delete(e.pointerId);
      if (state.leanMode === 'hold' || (state.leanMode === 'mixed' && held >= 220)) setLean(0);
      return;
    }
    if (ptr.role === 'releaseFire') {
      if (isCancel || !state.releaseArmed) {
        state.releaseArmed = false; state.scoped = false;
        ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
        return;
      }
      const cr = el.btnCancelRelease.getBoundingClientRect();
      if (!el.btnCancelRelease.classList.contains('hidden-ctrl') &&
          e.clientX >= cr.left - 8 && e.clientX <= cr.right + 8 &&
          e.clientY >= cr.top - 8 && e.clientY <= cr.bottom + 8) {
        cancelReleaseShot();
        return;
      }
      releaseFire(false);
    }
  }
  window.addEventListener('pointerup', e => onPointerFinish(e, false));
  window.addEventListener('pointercancel', e => onPointerFinish(e, true));

  function updateJoystickFromPointer(e, joyEl) {
    const rect = joyEl.getBoundingClientRect();
    const maxR = rect.width * 0.42;
    if (maxR <= 0) return;
    let dx = e.clientX - (rect.left + rect.width / 2);
    let dy = e.clientY - (rect.top + rect.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    joyVec.x = dx / maxR; joyVec.y = -dy / maxR;
    el.joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  }

  function rotateAimByPixels(dx, dy, isAdsDrag) {
    const curFov = ST.sim.getEffectiveFov();
    const fovFactor = Math.tan(curFov * 0.5) / Math.tan(ST.SCOPE_FOV[1] * 0.5);
    const isScopedView = state.scopeLerp > 0.35 || state.scoped;
    const sens = isScopedView ? (isAdsDrag ? state.adsSens : state.scopeSens) : state.cameraSens;
    const radPerPx = 0.0038 * fovFactor * (0.22 + sens * 1.25);
    state.player.yaw = clamp(state.player.yaw - dx * radPerPx, -1.15, 1.15);
    state.player.pitch = clamp(state.player.pitch - dy * radPerPx, -0.42, 0.45);
  }

  function toggleScope(want) {
    state.releaseUnscopeTimer = 0;
    if (want && !state.scoped) {
      const t = ST.sim.findNearestActiveTarget();
      if (t) {
        const errDeg = ST.sim.angularErrorDegToTarget(t);
        state.stageMeta.lastPreScopeErrDeg = errDeg;
        if (state.stageIndex === 9) state.challengeStats.preScopeOffsets.push(errDeg);
      }
    }
    state.scoped = !!want;
    ST.ui.updateHudStatus();
  }

  function setLean(val) {
    state.player.lean = val;
    if (val !== 0 && state.peekOpensScope && !state.scoped) toggleScope(true);
    else if (val === 0 && state.peekOpensScope && state.scoped && state.fireMode === 'tap') state.scoped = false;
    ST.ui.updateHudStatus();
  }

  function cancelReleaseShot(viaSwap = false) {
    state.releaseArmed = false; state.scoped = false; state.releaseUnscopeTimer = 0;
    ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
    ST.ui.showFeedback('warn', 'Release Shot Cancelled', viaSwap
      ? 'Weapon swap cancelled the armed shot—matching how players cancel in PUBG Mobile.'
      : 'Shot cancelled. Note: This Cancel button is a simulator convenience; on a phone, players switch weapons or hit the opposite trigger.');
  }

  /* ---------- Keyboard controls (PC) ---------- */
  const KEY_AIM_SPEED = 520;
  function keyboardTick(dt) {
    if (kbKeys.has('ArrowLeft')) rotateAimByPixels(-KEY_AIM_SPEED * dt, 0, false);
    if (kbKeys.has('ArrowRight')) rotateAimByPixels(KEY_AIM_SPEED * dt, 0, false);
    if (kbKeys.has('ArrowUp')) rotateAimByPixels(0, -KEY_AIM_SPEED * dt, false);
    if (kbKeys.has('ArrowDown')) rotateAimByPixels(0, KEY_AIM_SPEED * dt, false);
    kbVec.x = (kbKeys.has('d') ? 1 : 0) - (kbKeys.has('a') ? 1 : 0);
    kbVec.y = (kbKeys.has('w') ? 1 : 0) - (kbKeys.has('s') ? 1 : 0);
    const m = Math.hypot(kbVec.x, kbVec.y);
    if (m > 1) { kbVec.x /= m; kbVec.y /= m; }
  }

  function keyName(ev) {
    const k = ev.key;
    if (k === ' ') return ' ';
    if (k.length === 1) return k.toLowerCase();
    return k;
  }

  window.addEventListener('keydown', (ev) => {
    ST.audio.unlock();
    const k = keyName(ev);
    if (ev.target.closest && ev.target.closest('input, textarea, select')) return;
    if (ev.repeat && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) return;

    switch (k) {
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
      case 'w': case 'a': case 's': case 'd':
        kbKeys.add(k); ev.preventDefault(); break;
      case ' ':
        ev.preventDefault();
        if (state.hudEditing) break;
        spaceHeld = true;
        pressFire(true, null);
        break;
      case 'f':
        if (!state.hudEditing) toggleScope(!state.scoped);
        break;
      case 'c':
        if (state.features.crouch && !state.hudEditing) { state.player.crouched = !state.player.crouched; ST.ui.updateHudStatus(); }
        break;
      case 'r':
        if (!state.hudEditing) ST.sim.startReload(false);
        break;
      case 'q':
        if (state.features.peek && !state.hudEditing) setLean(state.player.lean === -1 ? 0 : -1);
        break;
      case 'e':
        if (state.features.peek && !state.hudEditing) setLean(state.player.lean === 1 ? 0 : 1);
        break;
      case 'v':
        if (!state.hudEditing) ST.sim.switchWeapon();
        break;
      case 'x':
        if (state.releaseArmed) cancelReleaseShot(false);
        break;
      case 'h':
        if (!state.hudEditing) ST.sim.healPlayer();
        break;
      case 't':
        if (state.lastShotReplay) {
          state.replayActive = !state.replayActive;
          state.replayTime = 0;
          if (state.features.insetAllowed) { state.showInset = true; ST.ui.updateInsetVisibility(); }
          ST.ui.syncReplayButton(true);
        }
        break;
      case 'p':
        if (state.stageIndex === 5 || state.stageIndex === 7 || state.stageIndex === 9) {
          state.targetRunning = !state.targetRunning;
          ST.ui.renderQuickControls();
        }
        break;
      case 'g':
        if (!state.hudEditing) { exitPointerLockSafe(); ST.nav.toggleSheet(); }
        break;
      case 'm':
        if (!state.hudEditing) {
          state.pcAimMode = state.pcAimMode === 'lock' ? 'drag' : 'lock';
          if (state.pcAimMode === 'drag') exitPointerLockSafe();
          ST.ui.saveLayoutAndPrefs();
          ST.ui.syncTopbarControls();
          ST.ui.updateHudStatus();
        }
        break;
      case '[':
        if (state.stageIndex > 0) { exitPointerLockSafe(); ST.app.loadStage(state.stageIndex - 1); }
        break;
      case ']':
        if (state.stageIndex < ST.LESSONS.length - 1) { exitPointerLockSafe(); ST.app.loadStage(state.stageIndex + 1); }
        break;
      case 'Escape':
        if (state.hudEditing) ST.nav.toggleHudEditor(false);
        else if (state.sheetOpen) ST.nav.closeSheet();
        else { ST.ui.hideFeedback(); state.replayActive = false; ST.ui.syncReplayButton(false); }
        break;
    }
  });

  window.addEventListener('keyup', (ev) => {
    const k = keyName(ev);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) {
      kbKeys.delete(k);
    }
    if (k === ' ') {
      spaceHeld = false;
      releaseFire(false);
    }
  });

  function autoFireTick() {
    if (state.weapon !== 'AR' || state.arCooldown > 0) return;
    if (pcMouseLeftHeld || spaceHeld) { ST.sim.attemptFireShot(); return; }
    for (const ptr of activePointers.values()) {
      if (ptr.role === 'arFire') { ST.sim.attemptFireShot(); return; }
    }
  }

  let gyroBound = false;
  async function toggleGyroCycle() {
    const order = ['off', 'scope', 'always'];
    const next = order[(order.indexOf(state.gyroMode) + 1) % order.length];
    if (next !== 'off') {
      const ok = await initGyroSensor();
      if (!ok) { state.gyroMode = 'off'; ST.ui.applyHudLayout(); ST.ui.renderQuickControls(); return; }
    }
    state.gyroMode = next; state.gyroBaseline = null;
    ST.ui.applyHudLayout(); ST.ui.renderQuickControls();
    if (state.sheetTab === 'settings' && state.sheetOpen) ST.ui.renderSheetContent();
  }

  async function initGyroSensor() {
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      ST.ui.showFeedback('warn', 'Gyroscope Unavailable', 'No motion sensor API detected on this device/PC. Mouse & touch controls remain active.');
      return false;
    }
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          ST.ui.showFeedback('warn', 'Motion Permission Denied', 'Sensor access was denied.');
          return false;
        }
      }
    } catch {
      ST.ui.showFeedback('warn', 'Sensor Blocked', 'Motion sensors are unavailable here.');
      return false;
    }
    if (!gyroBound) {
      gyroBound = true;
      let saw = false;
      window.addEventListener('deviceorientation', (ev) => {
        if (ev.beta === null || ev.gamma === null) return;
        saw = true;
        state.gyroLast = { alpha: ev.alpha || 0, beta: ev.beta, gamma: ev.gamma };
        if (state.gyroMode === 'off' || (state.gyroMode === 'scope' && !state.scoped)) {
          state.gyroBaseline = { ...state.gyroLast }; return;
        }
        if (!state.gyroBaseline) { state.gyroBaseline = { ...state.gyroLast }; return; }
        let dA = state.gyroLast.alpha - state.gyroBaseline.alpha;
        if (dA > 180) dA -= 360; if (dA < -180) dA += 360;
        const dG = state.gyroLast.gamma - state.gyroBaseline.gamma;
        state.gyroBaseline = { ...state.gyroLast };
        const sc = (state.scoped ? 0.008 : 0.015) * state.gyroSens;
        state.player.yaw = clamp(state.player.yaw + dA * sc, -1.15, 1.15);
        state.player.pitch = clamp(state.player.pitch + dG * sc, -0.42, 0.45);
      });
      setTimeout(() => {
        if (!saw && state.gyroMode !== 'off') {
          state.gyroMode = 'off';
          ST.ui.applyHudLayout(); ST.ui.renderQuickControls();
          ST.ui.showFeedback('warn', 'No Gyro Data', 'No gyroscope events arrived (expected on desktop PCs).');
        }
      }, 900);
    }
    return true;
  }

  ST.input = {
    getMoveVector, isKeyboardMoving, clearAllPointers, exitPointerLockSafe,
    pressFire, releaseFire, toggleScope, setLean, cancelReleaseShot,
    rotateAimByPixels, keyboardTick, autoFireTick, toggleGyroCycle
  };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/ui/nav.js`
```javascript
/* ============================================================
   ui/nav.js — top bar navigation, PC toggles, sheet, HUD editor
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function blurOnMouse(btn) {
    btn.addEventListener('click', (ev) => { if (ev.detail > 0) btn.blur(); });
  }

  function renderStageStepper() {
    el.stageStepper.innerHTML = '';
    ST.LESSONS.forEach((lesson, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'stage-step';
      if (idx < state.stageIndex) b.classList.add('done');
      if (idx === state.stageIndex) b.classList.add('current');
      b.title = `${lesson.id} — ${lesson.title}`;
      b.setAttribute('aria-label', `Go to stage ${idx + 1}: ${lesson.title}`);
      const dot = document.createElement('span');
      dot.className = 'dot';
      b.appendChild(dot);
      b.addEventListener('click', (ev) => { if (ev.detail > 0) b.blur(); ST.app.loadStage(idx); });
      el.stageStepper.appendChild(b);
    });
  }

  function openSheet() {
    state.sheetOpen = true;
    el.sideSheet.classList.add('open');
    el.btnSheet.classList.add('active');
    ST.ui.hideFeedback();
    ST.ui.renderSheetContent();
    setTimeout(ST.ui.applyHudLayout, 60);
  }
  function closeSheet() {
    state.sheetOpen = false;
    el.sideSheet.classList.remove('open');
    el.btnSheet.classList.remove('active');
    setTimeout(ST.ui.applyHudLayout, 60);
  }
  function toggleSheet() { state.sheetOpen ? closeSheet() : openSheet(); }

  function toggleHudEditor(force) {
    const want = force === undefined ? !state.hudEditing : !!force;
    state.hudEditing = want;
    if (want) ST.input.exitPointerLockSafe();
    document.body.classList.toggle('hud-editing', want);
    el.editorToolbar.classList.toggle('visible', state.hudEditing);
    el.btnHudEdit.classList.toggle('active', state.hudEditing);
    if (state.hudEditing) ST.ui.selectEditorControl(state.selectedCtrlId || 'btnFireRight');
    ST.ui.applyHudLayout();
  }

  function initNavBindings() {
    [
      el.btnPrev, el.btnNext, el.btnRetry, el.btnReset,
      el.btnAimMode, el.btnPhoneHud, el.btnMute, el.btnSheet, el.btnHudEdit,
      el.btnReplay, el.btnDismissFb
    ].filter(Boolean).forEach(blurOnMouse);

    el.btnPrev.addEventListener('click', () => ST.app.loadStage(state.stageIndex - 1));
    el.btnNext.addEventListener('click', () => ST.app.loadStage(state.stageIndex + 1));
    el.btnRetry.addEventListener('click', () => ST.app.loadStage(state.stageIndex));
    el.btnReset.addEventListener('click', () => {
      state.challengeStats = { shots: 0, hits: 0, headshots: 0, preScopeOffsets: [], exposures: [], coverBlockedShots: 0 };
      ST.app.loadStage(0);
      ST.ui.showFeedback('good', 'Lessons Reset', 'Returned to Stage 1 while preserving your custom Phone HUD layout.');
    });

    if (el.btnAimMode) {
      el.btnAimMode.addEventListener('click', () => {
        state.pcAimMode = state.pcAimMode === 'lock' ? 'drag' : 'lock';
        if (state.pcAimMode === 'drag') ST.input.exitPointerLockSafe();
        ST.ui.saveLayoutAndPrefs();
        ST.ui.syncTopbarControls();
        ST.ui.updateHudStatus();
      });
    }

    if (el.btnPhoneHud) {
      el.btnPhoneHud.addEventListener('click', () => {
        const order = ['on', 'dim', 'off'];
        state.phoneHudMode = order[(order.indexOf(state.phoneHudMode) + 1) % order.length];
        ST.ui.saveLayoutAndPrefs();
        ST.ui.syncTopbarControls();
        ST.ui.applyHudLayout();
      });
    }

    if (el.btnMute) {
      el.btnMute.addEventListener('click', () => {
        state.muted = !state.muted;
        ST.ui.saveLayoutAndPrefs();
        ST.ui.syncTopbarControls();
      });
    }

    el.btnSheet.addEventListener('click', toggleSheet);
    el.btnCloseSheet.addEventListener('click', closeSheet);
    el.sheetTabLesson.addEventListener('click', () => {
      state.sheetTab = 'lesson';
      el.sheetTabLesson.classList.add('active'); el.sheetTabSettings.classList.remove('active');
      ST.ui.renderSheetContent();
    });
    el.sheetTabSettings.addEventListener('click', () => {
      state.sheetTab = 'settings';
      el.sheetTabSettings.classList.add('active'); el.sheetTabLesson.classList.remove('active');
      ST.ui.renderSheetContent();
    });

    el.btnHudEdit.addEventListener('click', () => toggleHudEditor());
    el.edDone.addEventListener('click', () => {
      toggleHudEditor(false);
      ST.ui.saveLayoutAndPrefs(); ST.ui.applyHudLayout();
      ST.ui.showFeedback('good', 'Phone Layout Saved', 'You can test your phone button layout by clicking controls in Drag mode or on a touchscreen.');
    });
    el.edPreset2.addEventListener('click', () => {
      state.activePreset = 'twoThumb';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.twoThumb));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl(state.selectedCtrlId);
    });
    el.edPreset3.addEventListener('click', () => {
      state.activePreset = 'threeFinger';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.threeFinger));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireLeft');
    });
    el.edRestore.addEventListener('click', () => {
      state.activePreset = 'twoThumb';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.twoThumb));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireRight');
    });
    el.edToggleLeftFire.addEventListener('click', () => {
      state.layout.btnFireLeft.visible = !state.layout.btnFireLeft.visible;
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireLeft');
    });
    el.edSize.addEventListener('input', () => {
      const base = ST.PRESET_LAYOUTS.twoThumb[state.selectedCtrlId].size;
      state.layout[state.selectedCtrlId].size = Math.round(base * Number(el.edSize.value));
      ST.ui.saveLayoutAndPrefs(); ST.ui.applyHudLayout();
    });
    el.edOpacity.addEventListener('input', () => {
      state.layout[state.selectedCtrlId].opacity = Number(el.edOpacity.value);
      ST.ui.saveLayoutAndPrefs(); ST.ui.applyHudLayout();
    });

    el.btnReplay.addEventListener('click', () => {
      if (!state.lastShotReplay) return;
      state.replayActive = !state.replayActive;
      state.replayTime = 0;
      if (state.features.insetAllowed) { state.showInset = true; ST.ui.updateInsetVisibility(); }
      ST.ui.syncReplayButton(true);
    });
    el.btnDismissFb.addEventListener('click', () => {
      ST.ui.hideFeedback();
      state.replayActive = false;
      ST.ui.syncReplayButton(false);
    });
    el.tabSide.addEventListener('click', () => { state.insetMode = 'side'; ST.ui.updateInsetVisibility(); });
    el.tabTop.addEventListener('click', () => { state.insetMode = 'top'; ST.ui.updateInsetVisibility(); });
    el.btnCloseInset.addEventListener('click', () => { state.showInset = false; ST.ui.updateInsetVisibility(); });
    el.btnPortraitFallback.addEventListener('click', () => {
      state.portraitBypassed = true;
      el.portraitGuard.classList.remove('visible');
    });
  }

  ST.nav = { renderStageStepper, openSheet, closeSheet, toggleSheet, toggleHudEditor, initNavBindings };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/inset.js`
```javascript
/* ============================================================
   render/inset.js — ballistic inset (side drop view / top lead view)
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp } = ST.math;
  const ictx = ST.insetCtx, state = ST.state;

  function renderInset() {
    if (!state.showInset) return;
    const rect = ST.el.insetCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(1, Math.floor(rect.width)), H = Math.max(1, Math.floor(rect.height));
    if (ST.el.insetCanvas.width !== W * dpr || ST.el.insetCanvas.height !== H * dpr) {
      ST.el.insetCanvas.width = W * dpr; ST.el.insetCanvas.height = H * dpr;
    }
    ictx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ictx.fillStyle = '#0a1017';
    ictx.fillRect(0, 0, W, H);
    ictx.strokeStyle = 'rgba(255,255,255,0.045)';
    ictx.lineWidth = 1;
    for (let gx = 10; gx < W; gx += 14) { ictx.beginPath(); ictx.moveTo(gx, 0); ictx.lineTo(gx, H); ictx.stroke(); }
    for (let gy = 10; gy < H; gy += 14) { ictx.beginPath(); ictx.moveTo(0, gy); ictx.lineTo(W, gy); ictx.stroke(); }

    const rep = state.lastShotReplay;
    const pad = 14, pW = W - pad * 2, pH = H - pad * 2;
    if (!rep) {
      ictx.fillStyle = '#8296ab';
      ictx.font = '11px sans-serif'; ictx.textAlign = 'center';
      ictx.fillText('Fire a shot to inspect trajectory', W / 2, H / 2 + 4);
      return;
    }

    const maxZ = Math.max(80, rep.trajectory[rep.trajectory.length - 1].z + 10);

    if (state.insetMode === 'side') {
      const groundY = H - pad;
      const maxY = 4.2;
      const toX = z => pad + (z / maxZ) * pW;
      const toY = y => groundY - (y / maxY) * pH;

      ictx.strokeStyle = '#374759'; ictx.lineWidth = 1.5;
      ictx.beginPath(); ictx.moveTo(pad, groundY); ictx.lineTo(W - pad, groundY); ictx.stroke();

      if (rep.targetAtClosest) {
        const tx = toX(rep.targetAtClosest.z);
        const yTop = toY(rep.targetAtClosest.y + 1.75), yBot = toY(rep.targetAtClosest.y);
        ictx.fillStyle = 'rgba(62,207,138,0.35)';
        ictx.fillRect(tx - 3, yTop, 6, yBot - yTop);
        ictx.strokeStyle = 'rgba(62,207,138,0.8)'; ictx.lineWidth = 1;
        ictx.strokeRect(tx - 3, yTop, 6, yBot - yTop);
      }

      ictx.save();
      ictx.setLineDash([4, 4]); ictx.strokeStyle = 'rgba(232,165,59,0.75)'; ictx.lineWidth = 1.5;
      ictx.beginPath();
      ictx.moveTo(toX(rep.muzzlePos.z), toY(rep.muzzlePos.y));
      ictx.lineTo(toX(maxZ), toY(rep.muzzlePos.y + (rep.aimDir.y / Math.max(0.1, rep.aimDir.z)) * (maxZ - rep.muzzlePos.z)));
      ictx.stroke();
      ictx.restore();

      for (const pass of [{ style: 'rgba(77,166,255,0.16)', width: 5 }, { style: '#4da6ff', width: 2 }]) {
        ictx.strokeStyle = pass.style; ictx.lineWidth = pass.width;
        ictx.beginPath();
        rep.trajectory.forEach((pt, idx) => {
          if (state.replayActive && pt.t > state.replayTime) return;
          const sx = toX(pt.z), sy = clamp(toY(pt.y), 4, H - 4);
          if (idx === 0) ictx.moveTo(sx, sy); else ictx.lineTo(sx, sy);
        });
        ictx.stroke();
      }
    } else {
      // Top-down lead view: -X is screen-right, +X is screen-left
      const cx = W / 2, spanX = 28;
      const toX = x => cx - (x / spanX) * (pW * 0.9);
      const toZ = z => H - pad - (z / maxZ) * pH;

      if (rep.targetAtFire) {
        ictx.strokeStyle = 'rgba(255,255,255,0.65)'; ictx.lineWidth = 1.5;
        ictx.setLineDash([2, 2]);
        ictx.strokeRect(toX(rep.targetAtFire.x) - 4, toZ(rep.targetAtFire.z) - 4, 8, 8);
        ictx.setLineDash([]);
      }
      if (rep.targetAtClosest) {
        ictx.fillStyle = '#3ecf8a';
        ictx.fillRect(toX(rep.targetAtClosest.x) - 4, toZ(rep.targetAtClosest.z) - 4, 8, 8);
        if (rep.targetAtFire && Math.abs(rep.targetAtClosest.x - rep.targetAtFire.x) > 0.2) {
          ictx.strokeStyle = 'rgba(62,207,138,0.7)'; ictx.lineWidth = 1.5;
          ictx.beginPath();
          ictx.moveTo(toX(rep.targetAtFire.x), toZ(rep.targetAtFire.z));
          ictx.lineTo(toX(rep.targetAtClosest.x), toZ(rep.targetAtClosest.z));
          ictx.stroke();
        }
      }
      for (const pass of [{ style: 'rgba(77,166,255,0.16)', width: 5 }, { style: '#4da6ff', width: 2 }]) {
        ictx.strokeStyle = pass.style; ictx.lineWidth = pass.width;
        ictx.beginPath();
        rep.trajectory.forEach((pt, idx) => {
          if (state.replayActive && pt.t > state.replayTime) return;
          const sx = toX(pt.x), sy = toZ(pt.z);
          if (idx === 0) ictx.moveTo(sx, sy); else ictx.lineTo(sx, sy);
        });
        ictx.stroke();
      }
    }

    ictx.font = 'bold 8.5px sans-serif'; ictx.fillStyle = '#5f7288';
    if (state.insetMode === 'side') {
      ictx.textAlign = 'left';  ictx.fillText('0 m', pad, H - 3.5);
      ictx.textAlign = 'right'; ictx.fillText(`${Math.round(maxZ)} m`, W - pad, H - 3.5);
    } else {
      ictx.textAlign = 'center'; ictx.fillText('0 m', W / 2, H - 3.5);
      ictx.fillText(`${Math.round(maxZ)} m`, W / 2, pad - 4);
    }

    ictx.font = 'bold 8.5px sans-serif';
    const legend = state.insetMode === 'side' ? 'Dashed = Aim · Blue = Bullet Drop' : 'Box = At Fire · Green = At Impact';
    const lw = ictx.measureText(legend).width;
    ictx.fillStyle = 'rgba(10,16,23,0.78)';
    ictx.fillRect(4, 4, lw + 10, 13);
    ictx.fillStyle = '#c6d2e0'; ictx.textAlign = 'left';
    ictx.fillText(legend, 9, 13.5);
  }

  ST.render = ST.render || {};
  ST.render.renderInset = renderInset;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/overlays.js`
```javascript
/* ============================================================
   render/overlays.js — crosshair, smooth scope glass, reload/bolt
   indicators, TPP/FPP silhouette, muzzle flash & hit markers
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp, roundRectPath } = ST.math;
  const ctx = ST.ctx, state = ST.state;

  function drawReloadBoltArc(cx, cy, radius) {
    if (state.reloadTimer > 0 && state.reloadDuration > 0) {
      const pct = clamp(1 - state.reloadTimer / state.reloadDuration, 0, 1);
      ctx.save();
      ctx.strokeStyle = 'rgba(15, 22, 32, 0.75)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#4da6ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      ctx.stroke();
      ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#9fd0ff';
      ctx.fillText(`RELOADING ${state.reloadTimer.toFixed(1)}s`, cx, cy + radius + 15);
      ctx.restore();
    } else if (state.weapon === 'SR' && state.boltCooldown > 0 && state.followThroughTimer <= 0) {
      const cycleMax = ST.SIM_PHYSICS.srBoltCycle - ST.SIM_PHYSICS.srFollowThrough;
      const pct = clamp(1 - state.boltCooldown / Math.max(0.1, cycleMax), 0, 1);
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 165, 59, 0.25)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#e8a53b';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      ctx.stroke();
      ctx.font = 'bold 9.5px sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#f5c566';
      ctx.fillText('CYCLING BOLT', cx, cy + radius + 14);
      ctx.restore();
    }
  }

  function drawNormalCrosshair(W, H, blocked, alpha = 1) {
    if (alpha <= 0.02) return;
    const cx = W * 0.5, cy = H * 0.5;
    const moveGap = state.player.movingSpeed > 0.5 ? 7 : 0;
    const bloomGap = state.recoil.bloom * 12;
    const kickGap = state.recoil.visualKick * 5;
    const gap = 8 + moveGap + bloomGap + kickGap;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.lineCap = 'butt';
    for (const [col, lw] of [['rgba(10,14,19,0.85)', 4], [blocked ? '#ef5350' : 'rgba(255,255,255,0.95)', 2]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(cx - gap - 9, cy); ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy);     ctx.lineTo(cx + gap + 9, cy);
      ctx.moveTo(cx, cy - gap - 9); ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap);     ctx.lineTo(cx, cy + gap + 9);
      ctx.stroke();
    }
    ctx.fillStyle = blocked ? '#ef5350' : '#fff';
    ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill();

    drawReloadBoltArc(cx, cy, 22);

    if (blocked) {
      const msg = '⊗ BARREL BLOCKED BY COVER';
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      const w = ctx.measureText(msg).width;
      roundRectPath(ctx, cx - w / 2 - 8, cy + 36, w + 16, 17, 6);
      ctx.fillStyle = 'rgba(46,14,14,0.72)'; ctx.fill();
      ctx.strokeStyle = 'rgba(239,83,80,0.5)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#ff8a87';
      ctx.fillText(msg, cx, cy + 48);
    }
    ctx.restore();
  }

  function drawScopeOverlay(W, H, blocked, alpha = 1) {
    if (alpha <= 0.02) return;
    const cx = W * 0.5;
    const cy = H * 0.5 - state.recoil.visualKick * 6;
    const baseR = Math.min(W, H) * (H < 500 ? 0.35 : 0.40);
    const R = baseR * (0.90 + 0.10 * alpha);

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    ctx.fillStyle = 'rgba(6,9,13,0.96)';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.arc(cx, cy, R, 0, Math.PI * 2, true);
    ctx.fill();

    ctx.strokeStyle = '#39424e'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.arc(cx, cy, R + 4, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#161b22'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, R - 3, Math.PI * 1.15, Math.PI * 1.55); ctx.stroke();

    ctx.beginPath(); ctx.arc(cx, cy, R - 4, 0, Math.PI * 2); ctx.clip();

    ctx.fillStyle = 'rgba(130,160,190,0.05)';
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    ctx.strokeStyle = 'rgba(10,12,16,0.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx - R * 0.56, cy);
    ctx.moveTo(cx + R * 0.56, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy + R * 0.58); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    ctx.strokeStyle = '#e84545'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 6); ctx.lineTo(cx, cy); ctx.lineTo(cx + 5, cy - 6);
    ctx.stroke();

    const step = Math.max(13, R * 0.115);
    ctx.fillStyle = '#10131a';
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath(); ctx.arc(cx, cy + i * step, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx - i * step, cy, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + i * step, cy, 1.8, 0, Math.PI * 2); ctx.fill();
    }

    ctx.fillStyle = state.releaseArmed ? '#e8a53b' : '#e84545';
    ctx.beginPath(); ctx.arc(cx, cy, 2.6, 0, Math.PI * 2); ctx.fill();

    ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    const mag = `${state.scopeMag}x · ${state.ammo[state.weapon]}/${state.maxAmmo[state.weapon]}`;
    const mw = ctx.measureText(mag).width;
    roundRectPath(ctx, cx + R * 0.30, cy + R * 0.46, mw + 14, 16, 5);
    ctx.fillStyle = 'rgba(10,14,19,0.62)'; ctx.fill();
    ctx.fillStyle = 'rgba(232,165,59,0.95)';
    ctx.fillText(mag, cx + R * 0.30 + (mw + 14) / 2, cy + R * 0.46 + 11.5);

    if (state.weapon === 'SR' && state.boltCooldown > 0 && state.followThroughTimer <= 0) {
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = 'rgba(245,197,102,0.9)';
      ctx.fillText('CYCLING BOLT…', cx, cy - R * 0.65);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.035)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();

    if (blocked) {
      ctx.fillStyle = '#ff8a87'; ctx.font = 'bold 11px sans-serif';
      ctx.fillText('⊗ BARREL BLOCKED BY COVER', cx, cy + 28);
    }
    ctx.restore();
  }

  function drawTppPlayerSilhouette(W, H, blocked) {
    const kick = state.recoil.visualKick;
    const relDip = state.reloadTimer > 0 ? 14 : 0;
    const bX = W * 0.31 + state.player.leanLerp * 22;
    const bY = H + 14 + state.player.crouchLerp * 48;
    const crouch = state.player.crouchLerp;
    const legLen = H * (0.30 - crouch * 0.08);
    const torsoLen = H * (0.19 - crouch * 0.04);
    const hipY = bY - legLen;
    const shoY = hipY - torsoLen;
    ctx.save();
    ctx.fillStyle = 'rgba(10,13,18,0.32)';
    ctx.beginPath(); ctx.ellipse(bX, bY - 3, 38, 8, 0, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = '#1d2732'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bX - 6, hipY); ctx.lineTo(bX - 10, bY - 4);
    ctx.moveTo(bX + 6, hipY); ctx.lineTo(bX + 10, bY - 4);
    ctx.stroke();

    ctx.fillStyle = '#24303d';
    roundRectPath(ctx, bX - 17, shoY, 34, torsoLen + 10, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1.5; ctx.stroke();

    const headY = shoY - 13;
    ctx.fillStyle = '#3c4838';
    ctx.beginPath(); ctx.arc(bX, headY, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.stroke();

    ctx.strokeStyle = '#24303d'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bX + 12, shoY + 10);
    ctx.lineTo(bX + 26, shoY + 26 + relDip * 0.5);
    ctx.stroke();

    ctx.strokeStyle = blocked ? '#ef5350' : '#3a4450';
    ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bX + 20 - kick * 4, shoY + 16 + relDip);
    ctx.lineTo(W * 0.5, H * 0.5 + 28 - kick * 8 + relDip);
    ctx.stroke();
    ctx.restore();
  }

  function drawFppWeapon2D(W, H, blocked) {
    const kick = state.recoil.visualKick;
    const rel = state.reloadTimer > 0 ? Math.sin(clamp(1 - state.reloadTimer / Math.max(0.1, state.reloadDuration), 0, 1) * Math.PI) : 0;
    const bob = state.player.movingSpeed > 0.2 ? Math.sin(state.player.swayPhase) * 4 : 0;
    const sl = state.scopeLerp;
    const x0 = W * (0.76 - sl * 0.26) + kick * 10;
    const y0 = H * (0.92 - sl * 0.24) + kick * 16 + rel * 52 + bob;

    ctx.save();
    ctx.translate(x0, y0);
    ctx.rotate(-0.14 - kick * 0.08 + rel * 0.35);
    ctx.fillStyle = blocked ? '#7a2f2f' : '#26303c';
    roundRectPath(ctx, -18, -12, 130, 22, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1.2; ctx.stroke();
    // Scope tube silhouette
    ctx.fillStyle = '#18202a';
    roundRectPath(ctx, -8, -26, 62, 14, 5);
    ctx.fill();
    ctx.restore();
  }

  function drawMuzzleFlash(W, H) {
    const t = state.muzzleFlashTimer;
    const cx = state.scopeLerp > 0.45 ? W * 0.5 : W * 0.36;
    const cy = state.scopeLerp > 0.45 ? H * 0.56 : H * 0.72;
    const life = t / 0.12;
    const r = 16 + 22 * life;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.6);
    g.addColorStop(0, `rgba(255,236,170,${0.55 * life + 0.15})`);
    g.addColorStop(0.4, `rgba(255,190,80,${0.30 * life})`);
    g.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255,232,150,${0.7 * life})`; ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.25, cy + Math.sin(a) * r * 0.25);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawHitEffects(basis, focal, W, H) {
    const proj = ST.render.projectPoint;
    for (const fx of state.uiFx) {
      const life = 1 - fx.age / fx.ttl;
      if (fx.type === 'marker') {
        const cx = W * 0.5, cy = H * 0.5;
        const g = 7 + 7 * (1 - life);
        const col = fx.zone === 'HEAD' ? `rgba(255,93,90,${life})` : `rgba(255,255,255,${life})`;
        ctx.strokeStyle = col; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath();
        for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          ctx.moveTo(cx + dx * g, cy + dy * g);
          ctx.lineTo(cx + dx * (g + 7), cy + dy * (g + 7));
        }
        ctx.stroke();
      } else if (fx.type === 'dmg') {
        const sp = proj(fx.world, basis, focal, W, H);
        if (!sp) continue;
        const rise = fx.age / fx.ttl * 26;
        const col = fx.zone === 'HEAD' ? '#ff6b68' : (fx.zone === 'BODY' ? '#ffd28a' : '#d9e2ec');
        ctx.font = `bold ${fx.zone === 'HEAD' ? 15 : 13}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(10,14,19,0.65)';
        ctx.fillText(`-${fx.val}`, sp.x + 1, sp.y - 10 - rise + 1);
        ctx.globalAlpha = life;
        ctx.fillStyle = col;
        ctx.fillText(`-${fx.val}`, sp.x, sp.y - 10 - rise);
        ctx.globalAlpha = 1;
      }
    }
  }

  ST.render = ST.render || {};
  ST.render.drawNormalCrosshair = drawNormalCrosshair;
  ST.render.drawScopeOverlay = drawScopeOverlay;
  ST.render.drawTppPlayerSilhouette = drawTppPlayerSilhouette;
  ST.render.drawFppWeapon2D = drawFppWeapon2D;
  ST.render.drawMuzzleFlash = drawMuzzleFlash;
  ST.render.drawHitEffects = drawHitEffects;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/targets-view.js`
```javascript
/* ============================================================
   render/targets-view.js — humanoid target drawing & shot replay
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { roundRectPath } = ST.math;
  const ctx = ST.ctx, state = ST.state;
  const P = ST.SIM_PHYSICS;

  function drawTarget3D(t, basis, focal, W, H) {
    const s = t.scale;
    const proj = ST.render.projectPoint;
    const base = proj({ x: t.x, y: t.yBase, z: t.z }, basis, focal, W, H);
    const top  = proj({ x: t.x, y: t.yBase + P.targetStandH * s, z: t.z }, basis, focal, W, H);
    if (!base || !top) return;
    const pxH = Math.abs(base.y - top.y), pxW = pxH * 0.29, cx = base.x, bY = base.y;
    const flash = t.hitFlash > 0;
    const bodyCol = flash ? '#f26d6d' : (t.camo ? '#4a5542' : '#2f3742');
    const vestCol = t.vest >= 2 ? (t.camo ? '#545c4b' : '#3d4c5c') : bodyCol;
    const helmCol = t.helmet >= 3 ? '#2b2d30' : (t.helmet === 2 ? '#5d6b56' : '#8a7d65');
    const outline = 'rgba(10,14,19,0.55)';

    if (t.knocked) {
      ctx.fillStyle = vestCol;
      roundRectPath(ctx, cx - pxW * 0.95, bY - pxH * 0.30, pxW * 1.9, pxH * 0.26, Math.max(1, pxW * 0.18));
      ctx.fill(); ctx.strokeStyle = outline; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#d4aa88';
      ctx.beginPath(); ctx.arc(cx + pxW * 0.85, bY - pxH * 0.22, Math.max(3, pxW * 0.32), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = bodyCol; ctx.lineWidth = Math.max(1.5, pxW * 0.16);
      ctx.beginPath();
      ctx.moveTo(cx - pxW * 0.9, bY - pxH * 0.10);
      ctx.lineTo(cx - pxW * 1.35, bY - pxH * 0.02);
      ctx.moveTo(cx - pxW * 0.3, bY - pxH * 0.10);
      ctx.lineTo(cx - pxW * 0.75, bY - pxH * 0.02);
      ctx.stroke();
    } else {
      const stride = t.mode !== 'stationary' && state.targetRunning ? Math.sin(t.stridePhase) * pxW * 0.28 : 0;
      const legLW = Math.max(2, pxW * 0.30);
      ctx.strokeStyle = bodyCol; ctx.lineWidth = legLW; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - pxW * 0.2, bY - pxH * 0.44); ctx.lineTo(cx - pxW * 0.22 - stride, bY);
      ctx.moveTo(cx + pxW * 0.2, bY - pxH * 0.44); ctx.lineTo(cx + pxW * 0.22 + stride, bY);
      ctx.stroke();

      ctx.fillStyle = vestCol;
      roundRectPath(ctx, cx - pxW * 0.5, bY - pxH * 0.80, pxW, pxH * 0.38, Math.max(1.5, pxW * 0.14));
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();
      if (t.vest >= 2) {
        ctx.fillStyle = 'rgba(20,26,34,0.5)';
        ctx.fillRect(cx - pxW * 0.42, bY - pxH * 0.68, pxW * 0.84, pxH * 0.16);
      }

      ctx.strokeStyle = bodyCol; ctx.lineWidth = Math.max(1.6, pxW * 0.22); ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - pxW * 0.5, bY - pxH * 0.76);
      ctx.lineTo(cx - pxW * 0.42 + stride, bY - pxH * 0.52);
      ctx.moveTo(cx + pxW * 0.5, bY - pxH * 0.76);
      ctx.lineTo(cx + pxW * 0.42 - stride, bY - pxH * 0.52);
      ctx.stroke();

      const headY = bY - pxH * 0.90, headR = Math.max(3, pxH * 0.095);
      ctx.fillStyle = '#d4aa88';
      ctx.beginPath(); ctx.arc(cx, headY, headR * 0.86, 0, Math.PI * 2); ctx.fill();
      if (t.helmet > 0) {
        ctx.fillStyle = helmCol;
        ctx.beginPath(); ctx.arc(cx, headY - headR * 0.14, headR * 1.06, Math.PI, 0); ctx.fill();
        ctx.beginPath(); ctx.arc(cx, headY - headR * 0.14, headR * 1.06, 0, Math.PI); ctx.fill();
        if (t.helmet >= 3) {
          ctx.fillStyle = '#15171a';
          roundRectPath(ctx, cx - headR * 0.7, headY - headR * 0.12, headR * 1.4, headR * 0.5, 2);
          ctx.fill();
        }
      }
    }

    if (state.showOverlays) {
      const tagY = top.y - 12;
      if (t.hp < t.maxHp || t.knocked || t.helmet >= 3) {
        const bw = Math.max(30, pxW * 1.6);
        const byT = tagY - 8;
        roundRectPath(ctx, cx - bw / 2, byT, bw, 5, 2.5);
        ctx.fillStyle = 'rgba(12,17,24,0.82)'; ctx.fill();
        roundRectPath(ctx, cx - bw / 2, byT, Math.max(3, bw * (t.hp / t.maxHp)), 5, 2.5);
        ctx.fillStyle = t.knocked ? '#f0924a' : '#3ecf8a'; ctx.fill();
      }
      const dist = Math.round(Math.hypot(t.x - state.player.x, t.z - state.player.z));
      const label = t.knocked ? 'KNOCKED' : (t.helmet === 3 ? `Lv.3 · ${dist}m` : `${dist}m`);
      ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      const tw = ctx.measureText(label).width;
      roundRectPath(ctx, cx - tw / 2 - 6, tagY - 16, tw + 12, 13, 5);
      ctx.fillStyle = 'rgba(12,17,24,0.66)'; ctx.fill();
      ctx.fillStyle = 'rgba(240,245,250,0.95)';
      ctx.fillText(label, cx, tagY - 6);
    }
  }

  function drawReplayIn3D(rep, basis, focal, W, H) {
    const proj = ST.render.projectPoint;
    const aimEnd = {
      x: rep.muzzlePos.x + rep.aimDir.x * 260,
      y: rep.muzzlePos.y + rep.aimDir.y * 260,
      z: rep.muzzlePos.z + rep.aimDir.z * 260
    };
    const a0 = proj(rep.muzzlePos, basis, focal, W, H), a1 = proj(aimEnd, basis, focal, W, H);
    if (a0 && a1) {
      ctx.save();
      ctx.setLineDash([5, 5]); ctx.strokeStyle = 'rgba(232,165,59,0.75)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(a0.x, a0.y); ctx.lineTo(a1.x, a1.y); ctx.stroke();
      ctx.restore();
    }
    for (const pass of [
      { style: 'rgba(77,166,255,0.18)', width: 6 },
      { style: '#4da6ff', width: 2 }
    ]) {
      ctx.strokeStyle = pass.style; ctx.lineWidth = pass.width;
      ctx.beginPath();
      let st = false;
      for (const pt of rep.trajectory) {
        if (state.replayActive && pt.t > state.replayTime) break;
        const sp = proj(pt, basis, focal, W, H);
        if (sp) { if (!st) { ctx.moveTo(sp.x, sp.y); st = true; } else ctx.lineTo(sp.x, sp.y); }
      }
      ctx.stroke();
    }

    if (rep.targetAtFire) {
      const fB = proj({ x: rep.targetAtFire.x, y: rep.targetAtFire.y, z: rep.targetAtFire.z }, basis, focal, W, H);
      const fT = proj({ x: rep.targetAtFire.x, y: rep.targetAtFire.y + 1.75, z: rep.targetAtFire.z }, basis, focal, W, H);
      if (fB && fT) {
        const gh = Math.abs(fB.y - fT.y), gw = gh * 0.29;
        ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.strokeRect(fB.x - gw / 2, fT.y, gw, gh);
        ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('At Fire', fB.x, fT.y - 4);
        ctx.restore();
      }
    }
    if (state.replayActive && rep.trajectory.length) {
      const sample = rep.trajectory.find(pt => pt.t >= state.replayTime) || rep.trajectory[rep.trajectory.length - 1];
      const sp = proj(sample, basis, focal, W, H);
      if (sp) {
        ctx.fillStyle = '#e8a53b';
        ctx.beginPath(); ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(232,165,59,0.4)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sp.x, sp.y, 9, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }

  ST.render = ST.render || {};
  ST.render.drawTarget3D = drawTarget3D;
  ST.render.drawReplayIn3D = drawReplayIn3D;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/scene.js`
```javascript
/* ============================================================
   render/scene.js — main range scene (3D WebGL + 2D fallback)
   with unified trajectory replay, smooth ADS FOV & overlays
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp, mulberry32, shadeColor, roundRectPath } = ST.math;
  const ctx = ST.ctx, state = ST.state;

  function projectPoint(pt, basis, focal, W, H) {
    const rx = pt.x - basis.camPos.x, ry = pt.y - basis.camPos.y, rz = pt.z - basis.camPos.z;
    const cx = rx * basis.right.x + ry * basis.right.y + rz * basis.right.z;
    const cy = rx * basis.up.x + ry * basis.up.y + rz * basis.up.z;
    const cz = rx * basis.forward.x + ry * basis.forward.y + rz * basis.forward.z;
    if (cz <= 0.12) return null;
    return { x: W * 0.5 + (cx / cz) * focal, y: H * 0.5 - (cy / cz) * focal, z: cz };
  }

  function drawPoly3D(pts, basis, focal, W, H, fill, stroke) {
    const p2 = [];
    for (const p of pts) {
      const pr = projectPoint(p, basis, focal, W, H);
      if (!pr) return;
      p2.push(pr);
    }
    ctx.beginPath();
    ctx.moveTo(p2[0].x, p2[0].y);
    for (let i = 1; i < p2.length; i++) ctx.lineTo(p2[i].x, p2[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  let env = null;
  function ensureEnv() {
    if (env) return env;
    const rnd = mulberry32(0x5EED00A1);
    const clouds = [];
    for (let i = 0; i < 4; i++) {
      clouds.push({
        x: -95 + rnd() * 190, y: 44 + rnd() * 30, z: 255 + rnd() * 65,
        w: 18 + rnd() * 16, h: 3 + rnd() * 2.4, alpha: 0.09 + rnd() * 0.06
      });
    }
    const tufts = [];
    for (let i = 0; i < 170; i++) {
      tufts.push({
        x: -36 + rnd() * 72, z: 6 + rnd() * 320,
        h: 0.22 + rnd() * 0.22,
        c: ['#4d5941', '#55614a', '#3e4936', '#5a6650'][Math.floor(rnd() * 4)]
      });
    }
    const pebbles = [];
    for (let i = 0; i < 42; i++) {
      pebbles.push({ x: -34 + rnd() * 68, z: 8 + rnd() * 300, r: 0.09 + rnd() * 0.12 });
    }
    env = { clouds, tufts, pebbles };
    return env;
  }

  const RIDGE_FAR = [
    { x: -140, y: 0, z: 295 }, { x: -96, y: 15, z: 300 }, { x: -55, y: 9, z: 292 },
    { x: -8, y: 21, z: 300 }, { x: 42, y: 13, z: 294 }, { x: 92, y: 25, z: 300 },
    { x: 140, y: 0, z: 295 }
  ];
  const RIDGE_NEAR = [
    { x: -120, y: 0, z: 240 }, { x: -30, y: 14, z: 230 }, { x: 11, y: 6.2, z: 165 },
    { x: 45, y: 12, z: 225 }, { x: 120, y: 0, z: 240 }
  ];

  const SIDE_PROPS = [
    { x: -12, z: 105, w: 1.5, h: 1.6, d: 1.5, color: '#6b533b' },
    { x: 11,  z: 145, w: 1.8, h: 1.5, d: 1.6, color: '#5c5850' },
    { x: -4.5, z: 96, w: 1.4, h: 1.3, d: 1.2, color: '#6b533b' },
    { x: 4.2,  z: 138, w: 1.5, h: 1.4, d: 1.3, color: '#586153' }
  ];

  function drawSky(W, H, horizonY, basis, focal) {
    const hy = clamp(horizonY, 60, H);
    const sky = ctx.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, '#3f6a9e');
    sky.addColorStop(0.45, '#6f9cc8');
    sky.addColorStop(0.8, '#a9c3da');
    sky.addColorStop(1, '#d9e4ec');
    ctx.fillStyle = sky;
    ctx.fillRect(-40, -40, W + 80, hy + 40);

    const sun = projectPoint({ x: 55, y: 88, z: 275 }, basis, focal, W, H);
    if (sun && sun.y < hy) {
      const g = ctx.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, Math.max(60, W * 0.16));
      g.addColorStop(0, 'rgba(255,244,214,0.85)');
      g.addColorStop(0.25, 'rgba(255,236,190,0.35)');
      g.addColorStop(1, 'rgba(255,236,190,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sun.x - W * 0.2, sun.y - W * 0.2, W * 0.4, W * 0.4);
    }

    for (const c of ensureEnv().clouds) {
      const cp = projectPoint({ x: c.x, y: c.y, z: c.z }, basis, focal, W, H);
      if (!cp) continue;
      const scale = focal / c.z;
      ctx.fillStyle = `rgba(255,255,255,${c.alpha + 0.04})`;
      for (let k = 0; k < 3; k++) {
        const ox = (k - 1) * c.w * 0.55;
        ctx.beginPath();
        ctx.ellipse(cp.x + ox * scale, cp.y, c.w * scale * (0.75 + k * 0.15), c.h * scale * 1.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawGround(W, H, horizonY, basis, focal) {
    const hy = clamp(horizonY, 0, H - 10);
    const gnd = ctx.createLinearGradient(0, hy, 0, H);
    gnd.addColorStop(0, '#657256');
    gnd.addColorStop(0.35, '#4c5742');
    gnd.addColorStop(1, '#363e2f');
    ctx.fillStyle = gnd;
    ctx.fillRect(-40, hy, W + 80, H - hy + 80);

    const haze = ctx.createLinearGradient(0, hy - 26, 0, hy + 8);
    haze.addColorStop(0, 'rgba(217,228,236,0)');
    haze.addColorStop(0.75, 'rgba(217,228,236,0.34)');
    haze.addColorStop(1, 'rgba(217,228,236,0)');
    ctx.fillStyle = haze;
    ctx.fillRect(-40, hy - 26, W + 80, 34);

    const envs = ensureEnv();
    ctx.lineWidth = 1.4;
    for (const t of envs.tufts) {
      const b = projectPoint({ x: t.x, y: 0, z: t.z }, basis, focal, W, H);
      if (!b || b.z > 330 || b.z < 4) continue;
      const tp = projectPoint({ x: t.x, y: t.h, z: t.z }, basis, focal, W, H);
      if (!tp) continue;
      if (Math.abs(b.y - tp.y) < 1.4) continue;
      ctx.strokeStyle = t.c;
      ctx.beginPath(); ctx.moveTo(tp.x, tp.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (const p of envs.pebbles) {
      const pp = projectPoint({ x: p.x, y: 0.05, z: p.z }, basis, focal, W, H);
      if (!pp || pp.z > 300 || pp.z < 5) continue;
      const r = Math.max(0.6, (p.r * focal) / pp.z);
      ctx.fillStyle = '#585d50';
      ctx.beginPath(); ctx.ellipse(pp.x, pp.y, r, r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawRidges(basis, focal, W, H) {
    drawPoly3D(RIDGE_FAR, basis, focal, W, H, '#8ba0b0', 'rgba(60,75,90,0.25)');
    drawPoly3D(RIDGE_NEAR, basis, focal, W, H, '#445242', 'rgba(0,0,0,0.18)');
  }

  function drawDistanceBands(basis, focal, W, H) {
    ctx.lineWidth = 1;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    let lastChipX = -Infinity, lastChipY = -Infinity;
    for (let z = 50; z <= 320; z += 50) {
      const pL = projectPoint({ x: -35, y: 0, z }, basis, focal, W, H);
      const pR = projectPoint({ x: 35,  y: 0, z }, basis, focal, W, H);
      if (pL && pR) {
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(pL.x, pL.y); ctx.lineTo(pR.x, pR.y); ctx.stroke();
        ctx.setLineDash([]);
        const sP = projectPoint({ x: 19, y: 0.9, z }, basis, focal, W, H);
        if (sP) {
          const dx = Math.abs(sP.x - lastChipX), dy = Math.abs(sP.y - lastChipY);
          const lift = (dx < 52 && dy < 18) ? 22 : 0;
          const cX = sP.x, cY = sP.y - lift;
          roundRectPath(ctx, cX - 18, cY - 9, 36, 15, 5);
          ctx.fillStyle = 'rgba(12,17,24,0.78)'; ctx.fill();
          ctx.strokeStyle = 'rgba(232,165,59,0.35)'; ctx.lineWidth = 1; ctx.stroke();
          ctx.fillStyle = '#f0c268';
          ctx.fillText(`${z}m`, cX, cY + 2.5);
          lastChipX = cX; lastChipY = cY;
        }
      }
    }
  }

  function drawBox3D(box, basis, focal, W, H) {
    drawPoly3D([
      { x: box.minX, y: box.minY, z: box.minZ }, { x: box.maxX, y: box.minY, z: box.minZ },
      { x: box.maxX, y: box.maxY, z: box.minZ }, { x: box.minX, y: box.maxY, z: box.minZ }
    ], basis, focal, W, H, box.color, 'rgba(12,17,23,0.6)');
    drawPoly3D([
      { x: box.minX, y: box.maxY, z: box.minZ }, { x: box.maxX, y: box.maxY, z: box.minZ },
      { x: box.maxX, y: box.maxY, z: box.maxZ }, { x: box.minX, y: box.maxY, z: box.maxZ }
    ], basis, focal, W, H, shadeColor(box.color, 22), 'rgba(12,17,23,0.4)');
    if (basis.camPos.x > box.maxX) {
      drawPoly3D([
        { x: box.maxX, y: box.minY, z: box.minZ }, { x: box.maxX, y: box.minY, z: box.maxZ },
        { x: box.maxX, y: box.maxY, z: box.maxZ }, { x: box.maxX, y: box.maxY, z: box.minZ }
      ], basis, focal, W, H, shadeColor(box.color, -22), 'rgba(12,17,23,0.45)');
    } else if (basis.camPos.x < box.minX) {
      drawPoly3D([
        { x: box.minX, y: box.minY, z: box.minZ }, { x: box.minX, y: box.minY, z: box.maxZ },
        { x: box.minX, y: box.maxY, z: box.maxZ }, { x: box.minX, y: box.maxY, z: box.minZ }
      ], basis, focal, W, H, shadeColor(box.color, -22), 'rgba(12,17,23,0.45)');
    }
    drawPoly3D([
      { x: box.minX, y: box.maxY, z: box.minZ }, { x: box.maxX, y: box.maxY, z: box.minZ }
    ], basis, focal, W, H, null, 'rgba(255,255,255,0.20)');
  }

  function drawTracers(basis, focal, W, H) {
    for (const p of state.projectiles) {
      const pts = p.trajectory.slice(-8);
      if (pts.length < 2) continue;
      const lw = state.scopeLerp > 0.5 ? 2.2 : 1.6;
      for (const pass of [{ style: 'rgba(255,214,110,0.16)', width: lw * 3.4 }, { style: 'rgba(255,232,150,0.85)', width: lw }]) {
        ctx.strokeStyle = pass.style; ctx.lineWidth = pass.width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        let st = false;
        for (const pt of pts) {
          const sp = projectPoint(pt, basis, focal, W, H);
          if (sp) { if (!st) { ctx.moveTo(sp.x, sp.y); st = true; } else ctx.lineTo(sp.x, sp.y); }
        }
        ctx.stroke();
      }
    }
  }

  function drawParticles(basis, focal, W, H) {
    for (const pt of state.particles) {
      const sp = projectPoint(pt, basis, focal, W, H);
      if (!sp) continue;
      const r = Math.max(1.4, 40 / sp.z);
      const g = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, r * 2.2);
      g.addColorStop(0, pt.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, r * 2.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  function renderMainScene(dt) {
    const rect = ST.el.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(1, Math.floor(rect.width)), H = Math.max(1, Math.floor(rect.height));
    if (ST.el.canvas.width !== W * dpr || ST.el.canvas.height !== H * dpr) {
      ST.el.canvas.width = W * dpr; ST.el.canvas.height = H * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { basis, muzzleBlocked } = ST.sim.computeAimAndBlockage();
    const fov = ST.sim.getEffectiveFov();
    const focal = (H * 0.5) / Math.tan(fov * 0.5);

    const three = ST.three3d;
    if (three && three.active && three.enabled) {
      ctx.clearRect(0, 0, W, H);
      three.renderFrame({ basis, W, H, dt: dt || 0.016, fovRad: fov });

      // Draw replay & target tags cleanly over the 3D WebGL scene
      if (state.lastShotReplay && (state.replayActive || (state.showOverlays && state.features.insetAllowed))) {
        ST.render.drawReplayIn3D(state.lastShotReplay, basis, focal, W, H);
      }
    } else {
      ctx.save();
      if (Math.abs(state.player.leanLerp) > 0.01) {
        ctx.translate(W * 0.5, H * 0.5);
        ctx.rotate(state.player.leanLerp * 0.06);
        ctx.translate(-W * 0.5, -H * 0.5);
      }

      const hPt = projectPoint({ x: basis.camPos.x + basis.forward.x * 400, y: 0, z: basis.camPos.z + basis.forward.z * 400 }, basis, focal, W, H);
      const horizonY = hPt ? hPt.y : H * 0.48;

      drawSky(W, H, horizonY, basis, focal);
      drawGround(W, H, horizonY, basis, focal);
      drawRidges(basis, focal, W, H);

      for (const pr of SIDE_PROPS) {
        drawBox3D({
          minX: pr.x - pr.w / 2, maxX: pr.x + pr.w / 2,
          minY: 0, maxY: pr.h,
          minZ: pr.z - pr.d / 2, maxZ: pr.z + pr.d / 2,
          color: pr.color
        }, basis, focal, W, H);
      }

      const sortedTargets = [...state.targets].sort((a, b) => b.z - a.z);
      for (const t of sortedTargets) if (!t.eliminated) ST.render.drawTarget3D(t, basis, focal, W, H);

      if (state.lastShotReplay && (state.replayActive || (state.showOverlays && state.features.insetAllowed))) {
        ST.render.drawReplayIn3D(state.lastShotReplay, basis, focal, W, H);
      }

      drawTracers(basis, focal, W, H);
      for (const box of ST.COVER_BOXES) drawBox3D(box, basis, focal, W, H);
      drawDistanceBands(basis, focal, W, H);
      drawParticles(basis, focal, W, H);

      if (state.scopeLerp < 0.55) {
        if (state.viewMode === 'TPP') ST.render.drawTppPlayerSilhouette(W, H, muzzleBlocked);
        else ST.render.drawFppWeapon2D(W, H, muzzleBlocked);
      }
      if (state.muzzleFlashTimer > 0 && !state.suppressor) ST.render.drawMuzzleFlash(W, H);
      ctx.restore();
    }

    const sl = state.scopeLerp;
    if (sl < 0.48) ST.render.drawNormalCrosshair(W, H, muzzleBlocked, 1 - sl / 0.48);
    if (sl >= 0.42) ST.render.drawScopeOverlay(W, H, muzzleBlocked, clamp((sl - 0.42) / 0.58, 0, 1));

    ST.render.drawHitEffects(basis, focal, W, H);
  }

  ST.render = ST.render || {};
  ST.render.projectPoint = projectPoint;
  ST.render.drawPoly3D = drawPoly3D;
  ST.render.drawBox3D = drawBox3D;
  ST.render.renderMainScene = renderMainScene;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/config3d.js`
```javascript
/* ============================================================
   render/three3d/config3d.js — registry of 3D models & grip defaults
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  ST.THREE3D = {
    VERSION: '1.1.0',
    PREF_KEY: 'sniper_tutor_3d_prefs_v1',

    LIB: {
      three:       'https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js',
      gltfLoader:  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r147/examples/js/loaders/GLTFLoader.js'
    },

    MODELS: {
      person: {
        key: 'person',
        label: 'Soldier — rigged person',
        local: 'assets/models/Soldier.glb',
        cdn:   'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r147/examples/models/gltf/Soldier.glb',
        source: 'three.js examples / Mixamo',
        license: 'Free demo asset of the three.js project',
        targetHeight: 1.80,
        anim: { idle: 'Idle', walk: 'Walk', run: 'Run', tpose: 'TPose' },
        bones: {
          spine1:      'mixamorig:Spine1',
          spine2:      'mixamorig:Spine2',
          neck:        'mixamorig:Neck',
          rightArm:    'mixamorig:RightArm',
          rightForeArm:'mixamorig:RightForeArm',
          rightHand:   'mixamorig:RightHand',
          leftArm:     'mixamorig:LeftArm',
          leftForeArm: 'mixamorig:LeftForeArm',
          leftHand:    'mixamorig:LeftHand'
        },
        facingFlip: false
      },

      SR: {
        key: 'SR',
        label: 'Bolt sniper rifle',
        local: 'assets/models/sniper-rifle.glb',
        cdn:   'https://cdn.jsdelivr.net/gh/Touhid-HZ/shooter-asset-library@main/assets/weapons/q-guns50-sniperrifle-2.glb',
        source: 'Quaternius "50 Low-poly Guns"',
        license: 'CC0 1.0 Universal',
        targetLength: 1.18,
        axisFlip: false,
        anchors: { gripFrac: -0.49, foreFrac: 0.24, muzzleFrac: 1.0 }
      },

      AR: {
        key: 'AR',
        label: 'Automatic assault rifle',
        local: 'assets/models/assault-rifle.glb',
        cdn:   'https://cdn.jsdelivr.net/gh/Touhid-HZ/shooter-asset-library@main/assets/weapons/q-guns50-assaultrifle2-1.glb',
        source: 'Quaternius "50 Low-poly Guns"',
        license: 'CC0 1.0 Universal',
        targetLength: 0.88,
        axisFlip: false,
        anchors: { gripFrac: -0.43, foreFrac: 0.32, muzzleFrac: 1.0 }
      }
    },

    GRIP: {
      person: {
        rightWristTarget: [0.20, 1.36, -0.25],
        rightHand:    { rot: [0, 0, 0] },
        leftHand:     { rot: [0, 0, 0] },
        spineFollow: 0.55,
        handOffset: [0, 0, 0]
      },
      SR: { pos: [0, 0.02, 0], rot: [0, 0, 0], scale: 1.0 },
      AR: { pos: [0, 0.01, 0], rot: [0, 0, 0], scale: 1.0 },
      view: { pos: [0.26, -0.22, -0.5], rot: [2, -7, 2] }
    },

    ANIM: { walkSpeed: 0.35, runSpeed: 3.4, fadeTime: 0.25 },

    validate() {
      const errors = [];
      const need = (cond, msg) => { if (!cond) errors.push(msg); };
      const m = this.MODELS;
      need(!!m.person && !!m.SR && !!m.AR, 'MODELS missing person/SR/AR');
      if (m.person) {
        need(/^https:\/\//.test(m.person.cdn), 'person.cdn must be https');
        need(m.person.targetHeight > 0.5 && m.person.targetHeight < 3, 'person.targetHeight unrealistic');
        const anims = m.person.anim;
        need(anims && anims.idle && anims.walk && anims.run, 'person.anim must define idle/walk/run');
      }
      for (const k of ['SR', 'AR']) {
        const w = m[k];
        need(!!w, 'missing weapon ' + k);
        if (w) {
          need(/^https:\/\//.test(w.cdn), k + '.cdn must be https');
          need(w.targetLength > 0.3 && w.targetLength < 2.5, k + '.targetLength unrealistic');
          const a = w.anchors || {};
          need(typeof a.gripFrac === 'number' && typeof a.foreFrac === 'number' && typeof a.muzzleFrac === 'number', k + '.anchors incomplete');
        }
      }
      const g = this.GRIP;
      need(g && g.person && g.SR && g.AR && g.view, 'GRIP sections missing');
      const vecOk = (v, n) => Array.isArray(v) && v.length === n && v.every(x => typeof x === 'number' && isFinite(x));
      if (g.person) {
        for (const chain of ['rightHand', 'leftHand']) {
          need(g.person[chain] && vecOk(g.person[chain].rot, 3), 'GRIP.person.' + chain + '.rot must be 3 finite numbers');
        }
        need(vecOk(g.person.rightWristTarget, 3), 'GRIP.person.rightWristTarget must be vec3');
        need(vecOk(g.person.handOffset, 3), 'GRIP.person.handOffset must be vec3');
      }
      for (const k of ['SR', 'AR']) {
        if (g[k]) {
          need(vecOk(g[k].pos, 3) && vecOk(g[k].rot, 3), 'GRIP.' + k + ' pos/rot must be vec3');
          need(g[k].scale > 0.2 && g[k].scale < 4, 'GRIP.' + k + '.scale out of range');
        }
      }
      if (g.view) need(vecOk(g.view.pos, 3) && vecOk(g.view.rot, 3), 'GRIP.view must be vec3s');
      return { ok: errors.length === 0, errors };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/grip3d.js`
```javascript
/* ============================================================
   render/three3d/grip3d.js — person-holds-weapon IK engine
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  function deepMerge(base, patch) {
    if (patch === null || patch === undefined) return base;
    if (Array.isArray(base) && Array.isArray(patch)) return patch.slice();
    if (typeof base !== 'object' || base === null) return patch;
    if (typeof patch !== 'object' || Array.isArray(patch)) return patch;
    const out = {};
    for (const k of Object.keys(base)) out[k] = deepMerge(base[k], patch[k]);
    for (const k of Object.keys(patch)) if (!(k in out)) out[k] = patch[k];
    return out;
  }

  function parseGripOverride(query) {
    if (typeof query !== 'string' || !query) return { grip: null, errors: [] };
    const m = query.match(/grip64=([^&]+)/);
    if (!m) return { grip: null, errors: [] };
    let json = '';
    try {
      json = decodeURIComponent(m[1]);
      json = typeof atob === 'function'
        ? atob(json.replace(/-/g, '+').replace(/_/g, '/'))
        : Buffer.from(json.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    } catch { return { grip: null, errors: ['grip64: base64 decode failed'] }; }
    let obj = null;
    try { obj = JSON.parse(json); }
    catch { return { grip: null, errors: ['grip64: JSON parse failed'] }; }
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
      return { grip: null, errors: ['grip64: payload must be an object'] };
    }
    return { grip: obj, errors: [] };
  }

  const userGrip = ST.storage && ST.storage.safeLoad
    ? (ST.storage.safeLoad(T3.PREF_KEY + ':grip', null) || {})
    : {};
  const urlOverride = (typeof location !== 'undefined') ? parseGripOverride(location.search).grip : null;
  let grip = deepMerge(T3.GRIP, deepMerge(userGrip, urlOverride));

  function getGrip() { return grip; }
  function setUserGrip(patch) {
    const merged = deepMerge(userGrip, patch);
    try { if (ST.storage && ST.storage.safeSave) ST.storage.safeSave(T3.PREF_KEY + ':grip', merged); } catch {}
    Object.keys(userGrip).forEach((k) => delete userGrip[k]);
    Object.assign(userGrip, merged);
    grip = deepMerge(T3.GRIP, deepMerge(userGrip, urlOverride));
  }
  function resetUserGrip() {
    try { if (ST.storage && ST.storage.safeSave) ST.storage.safeSave(T3.PREF_KEY + ':grip', {}); } catch {}
    Object.keys(userGrip).forEach((k) => delete userGrip[k]);
    grip = deepMerge(T3.GRIP, urlOverride);
  }
  function exportGripJSON() { return JSON.stringify(deepMerge({}, grip), null, 2); }

  const lazy = {
    qw: null, qp: null, cur: null, dir: null, rot: null, m4: null, zero: null, up: null,
    init() {
      if (this.qw || typeof root.THREE === 'undefined') return !!this.qw;
      this.qw = new THREE.Quaternion(); this.qp = new THREE.Quaternion();
      this.cur = new THREE.Vector3(); this.dir = new THREE.Vector3();
      this.rot = new THREE.Quaternion(); this.m4 = new THREE.Matrix4();
      this.zero = new THREE.Vector3(0, 0, 0); this.up = new THREE.Vector3(0, 1, 0);
      return true;
    }
  };
  const has3D = () => lazy.init();

  function aimBoneAt(bone, worldTarget) {
    if (!has3D()) return;
    bone.updateWorldMatrix(true, false);
    bone.getWorldQuaternion(lazy.qw);
    lazy.cur.set(0, 1, 0).applyQuaternion(lazy.qw).normalize();
    bone.getWorldPosition(lazy.dir);
    lazy.dir.subVectors(worldTarget, lazy.dir);
    if (lazy.dir.lengthSq() < 1e-8) return;
    lazy.dir.normalize();
    lazy.rot.setFromUnitVectors(lazy.cur, lazy.dir);
    bone.parent.getWorldQuaternion(lazy.qp);
    lazy.qp.invert().multiply(lazy.rot).multiply(lazy.qw);
    bone.quaternion.copy(lazy.qp);
  }

  function poseBone(bone, rotDeg) {
    if (!has3D() || !bone) return;
    bone.quaternion.setFromEuler(new THREE.Euler(
      THREE.MathUtils.degToRad(rotDeg[0]),
      THREE.MathUtils.degToRad(rotDeg[1]),
      THREE.MathUtils.degToRad(rotDeg[2]),
      'XYZ'
    ));
  }

  function alignRigToAim(rig, handBone, aimDirWorld) {
    if (!has3D()) return;
    handBone.updateWorldMatrix(true, false);
    handBone.getWorldQuaternion(lazy.qw);
    lazy.m4.lookAt(lazy.zero, aimDirWorld, lazy.up);
    lazy.rot.setFromRotationMatrix(lazy.m4);
    lazy.qw.invert().multiply(lazy.rot);
    rig.quaternion.copy(lazy.qw);
  }

  function solveElbow(S, H, a, b, bendHint) {
    const u = new THREE.Vector3().subVectors(H, S);
    const d = Math.max(1e-4, u.length());
    u.divideScalar(d);
    const x = Math.min(a, Math.max(-a, (d * d + a * a - b * b) / (2 * d)));
    const h = Math.sqrt(Math.max(0, a * a - x * x));
    let n = new THREE.Vector3().copy(bendHint).addScaledVector(u, -bendHint.dot(u));
    if (n.lengthSq() < 1e-6) {
      n.set(u.y, u.z, u.x);
      n.addScaledVector(u, -n.dot(u));
    }
    n.normalize();
    return S.clone().addScaledVector(u, x).addScaledVector(n, h);
  }

  function boneDist(b1, b2) {
    const p1 = b1.getWorldPosition(new THREE.Vector3());
    const p2 = b2.getWorldPosition(new THREE.Vector3());
    return Math.max(1e-3, p1.distanceTo(p2));
  }

  function applyHold(ctx) {
    if (!has3D() || !ctx || !ctx.rig) return;
    const g = grip;
    const s = ctx.soldier;
    const holdEnabled = !(s && s.previewTPose);
    const bones = s ? s.bones : null;
    const back = s && s.group ? new THREE.Vector3(0, -1, 0) : null;

    if (holdEnabled && bones) {
      const rootObj = s.group;
      const H = new THREE.Vector3(
        g.person.rightWristTarget[0], g.person.rightWristTarget[1], g.person.rightWristTarget[2]
      ).applyMatrix4(rootObj.matrixWorld);
      const S = bones.rightArm.getWorldPosition(new THREE.Vector3());
      const a = boneDist(bones.rightArm, bones.rightForeArm);
      const b = boneDist(bones.rightForeArm, bones.rightHand);
      const elbowPt = solveElbow(S, H, a, b, back);
      aimBoneAt(bones.rightArm, elbowPt);
      aimBoneAt(bones.rightForeArm, H);
      if (g.person.rightHand && g.person.rightHand.rot) poseBone(bones.rightHand, g.person.rightHand.rot);
    }

    alignRigToAim(ctx.rig, ctx.handBone, ctx.aimDir);

    if (holdEnabled && bones && ctx.foreGripAnchor) {
      ctx.foreGripAnchor.updateWorldMatrix(true, false);
      const H = ctx.foreGripAnchor.getWorldPosition(new THREE.Vector3());
      H.y -= 0.06;
      const S = bones.leftArm.getWorldPosition(new THREE.Vector3());
      const a = boneDist(bones.leftArm, bones.leftForeArm);
      const b = boneDist(bones.leftForeArm, bones.leftHand);
      const elbowPt = solveElbow(S, H, a, b, back);
      aimBoneAt(bones.leftArm, elbowPt);
      aimBoneAt(bones.leftForeArm, H);
      if (g.person.leftHand && g.person.leftHand.rot) poseBone(bones.leftHand, g.person.leftHand.rot);
    }
  }

  ST.grip3d = {
    deepMerge, parseGripOverride,
    getGrip, setUserGrip, resetUserGrip, exportGripJSON,
    aimBoneAt, poseBone, alignRigToAim, applyHold
  };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/loader3d.js`
```javascript
/* ============================================================
   render/three3d/loader3d.js — loads the 3D GLB models
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  function injectScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.crossOrigin = 'anonymous';
      s.onload = () => resolve(src);
      s.onerror = () => reject(new Error('failed to load ' + src));
      document.head.appendChild(s);
    });
  }

  let libPromise = null;
  function ensureLibs() {
    if (libPromise) return libPromise;
    libPromise = (async () => {
      if (!root.THREE) {
        for (const src of ['assets/vendor/three.min.js', T3.LIB.three]) {
          try { await injectScript(src); } catch {}
          if (root.THREE) break;
        }
      }
      if (!root.THREE) throw new Error('three.js failed to initialize');
      if (!THREE.GLTFLoader) {
        for (const src of ['assets/vendor/GLTFLoader.js', T3.LIB.gltfLoader]) {
          try { await injectScript(src); } catch {}
          if (THREE.GLTFLoader) break;
        }
      }
      if (!THREE.GLTFLoader) throw new Error('GLTFLoader failed to initialize');
    })();
    return libPromise;
  }

  function bboxOf(object) {
    const box = new THREE.Box3().setFromObject(object);
    return box.isEmpty() ? null : box;
  }

  function bakeNodeTransforms(rootObj) {
    rootObj.updateMatrixWorld(true);
    rootObj.traverse((o) => {
      if (o.isMesh && !o.isSkinnedMesh) {
        o.updateWorldMatrix(true, false);
        o.geometry.applyMatrix4(o.matrixWorld);
      }
    });
    rootObj.traverse((o) => {
      o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix();
    });
    rootObj.updateMatrixWorld(true);
  }

  function normalizeModel(gltfScene, spec) {
    gltfScene.updateMatrixWorld(true);
    const box = bboxOf(gltfScene);
    if (!box) throw new Error('model has no geometry: ' + spec.key);
    const size = new THREE.Vector3();
    box.getSize(size);
    const isPerson = spec.key === 'person';
    const forward = new THREE.Vector3(0, 0, -1);
    let scale, rot;
    if (isPerson) {
      scale = spec.targetHeight / Math.max(0.01, size.y);
      rot = new THREE.Quaternion();
    } else {
      const longIdx = size.x > size.y && size.x > size.z ? 0 : (size.y > size.z ? 1 : 2);
      const long = new THREE.Vector3(longIdx === 0 ? 1 : 0, longIdx === 1 ? 1 : 0, longIdx === 2 ? 1 : 0);
      if (spec.axisFlip) long.negate();
      scale = spec.targetLength / Math.max(size.getComponent(longIdx), 0.01);
      rot = new THREE.Quaternion().setFromUnitVectors(long, forward);
    }
    const inner = new THREE.Object3D();
    inner.quaternion.copy(rot);
    inner.scale.setScalar(scale);
    inner.add(gltfScene);
    return { inner, scale, rot, box, size };
  }

  function parseGlbBase64(loader, b64) {
    return new Promise((resolve, reject) => {
      try {
        const bin = typeof atob === 'function' ? atob(b64) : null;
        if (!bin) throw new Error('atob unavailable');
        const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        loader.parse(buf.buffer, '', resolve, reject);
      } catch (e) { reject(e); }
    });
  }

  const cache = {};
  function loadOne(spec, onProgress) {
    if (cache[spec.key]) return cache[spec.key];
    cache[spec.key] = (async () => {
      await ensureLibs();
      const loader = new THREE.GLTFLoader();
      const sources = [];
      const embedded = root.ST_EMBEDDED_MODELS && root.ST_EMBEDDED_MODELS[spec.key];
      if (embedded) sources.push({ tag: 'embedded', data: embedded });
      sources.push({ url: spec.local, tag: 'local' });
      sources.push({ url: spec.cdn, tag: 'internet' });
      let lastErr = null;
      for (const src of sources) {
        try {
          let gltf;
          if (src.data) {
            if (onProgress) onProgress(spec.key, 'embedded', null);
            gltf = await parseGlbBase64(loader, src.data);
          } else {
            if (!src.url) continue;
            const url = src.url + (src.tag === 'internet'
              ? (src.url.includes('?') ? '&' : '?') + 'cachebust=' + T3.VERSION : '');
            gltf = await loader.loadAsync(url, (ev) => {
              if (onProgress) onProgress(spec.key, src.tag, ev);
            });
          }
          if (spec.key !== 'person') bakeNodeTransforms(gltf.scene);
          const norm = normalizeModel(gltf.scene, spec);
          return { spec, scene: gltf.scene, animations: gltf.animations || [], sourceUsed: src.tag, normalized: norm };
        } catch (e) { lastErr = e; }
      }
      throw new Error('could not load model "' + spec.key + '": ' + ((lastErr && lastErr.message) || 'all sources failed'));
    })();
    return cache[spec.key];
  }

  function loadModels(onProgress) {
    return Promise.all([
      loadOne(T3.MODELS.person, onProgress),
      loadOne(T3.MODELS.SR, onProgress),
      loadOne(T3.MODELS.AR, onProgress)
    ]).then(([person, sr, ar]) => ({ person, SR: sr, AR: ar }));
  }

  function findBone(rootObj, anyOfNames) {
    let found = null;
    rootObj.traverse((o) => {
      if (found || !o.isBone) return;
      for (const wanted of anyOfNames) {
        const n = (o.name || '').replace(/[:_\- ]/g, '').toLowerCase();
        const w = String(wanted).replace(/[:_\- ]/g, '').toLowerCase();
        if (n === w) { found = o; return; }
      }
    });
    return found;
  }

  ST.loader3d = { ensureLibs, loadModels, loadOne, normalizeModel, bakeNodeTransforms, findBone, bboxOf, parseGlbBase64 };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/soldier3d.js`
```javascript
/* ============================================================
   render/three3d/soldier3d.js — rigged 3D soldier character
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  function create(loaded) {
    const spec = loaded.spec;
    const model = loaded.scene;
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.frustumCulled = false; }
    });

    const group = new THREE.Group();
    group.add(model);

    const B = spec.bones;
    const bones = {
      spine1:      ST.loader3d.findBone(model, [B.spine1, 'Spine1']),
      spine2:      ST.loader3d.findBone(model, [B.spine2, 'Spine2']),
      neck:        ST.loader3d.findBone(model, [B.neck, 'Neck']),
      rightArm:    ST.loader3d.findBone(model, [B.rightArm, 'RightArm']),
      rightForeArm:ST.loader3d.findBone(model, [B.rightForeArm, 'RightForeArm']),
      rightHand:   ST.loader3d.findBone(model, [B.rightHand, 'RightHand']),
      leftArm:     ST.loader3d.findBone(model, [B.leftArm, 'LeftArm']),
      leftForeArm: ST.loader3d.findBone(model, [B.leftForeArm, 'LeftForeArm']),
      leftHand:    ST.loader3d.findBone(model, [B.leftHand, 'LeftHand'])
    };
    const missing = Object.keys(bones).filter((k) => !bones[k]);

    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const key of Object.keys(spec.anim)) {
      const clip = THREE.AnimationClip.findByName(loaded.animations, spec.anim[key]);
      if (clip) actions[key] = mixer.clipAction(clip);
    }
    let current = null, previewOverride = null;

    function setAction(name) {
      const next = actions[name];
      if (!next || next === current) return;
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(T3.ANIM.fadeTime).play();
      if (current) current.fadeOut(T3.ANIM.fadeTime);
      current = next;
    }
    if (actions.tpose) actions.tpose.play(), current = actions.tpose;

    let spine2AnimX = bones.spine2 ? bones.spine2.rotation.x : 0;

    function update(dt, player) {
      let want;
      if (previewOverride === 'tpose' || previewOverride === 'idle' || previewOverride === 'walk' || previewOverride === 'run') {
        want = previewOverride;
      } else {
        const spd = player.movingSpeed || 0;
        want = spd > T3.ANIM.runSpeed ? 'run' : spd > T3.ANIM.walkSpeed ? 'walk' : 'idle';
      }
      setAction(want);
      mixer.update(dt);
      if (bones.spine2) spine2AnimX = bones.spine2.rotation.x;
    }

    function applyAimSpine(pitch, crouchLerp) {
      if (!bones.spine2) return;
      const follow = ST.grip3d.getGrip().person.spineFollow;
      bones.spine2.rotation.x = spine2AnimX - pitch * follow + (crouchLerp || 0) * 0.35;
    }

    function place(player) {
      const yaw = player.yaw + (spec.facingFlip ? Math.PI : 0) + BASE_FACING;
      group.rotation.set(0, yaw, 0);
      group.rotation.order = 'YXZ';
      group.rotation.z = -(player.leanLerp || 0) * 0.14;
      group.position.set(player.x, -(player.crouchLerp || 0) * 0.22, player.z);
    }

    return {
      group, model, bones, mixer, actions, missing,
      update, applyAimSpine, place,
      get previewTPose() { return previewOverride === 'tpose'; },
      setPreview(kind) { previewOverride = kind; },
      sourceUsed: loaded.sourceUsed,
      spec
    };
  }

  const BASE_FACING = Math.PI;
  ST.soldier3d = { create, BASE_FACING };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/weapon3d.js`
```javascript
/* ============================================================
   render/three3d/weapon3d.js — 3D rifles with responsive recoil,
   ADS pull-in, bolt-cycling roll, reload & swap animations
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  function eulerDeg(d) {
    return new THREE.Euler(
      THREE.MathUtils.degToRad(d[0]),
      THREE.MathUtils.degToRad(d[1]),
      THREE.MathUtils.degToRad(d[2]),
      'XYZ'
    );
  }

  function create(loaded) {
    const spec = loaded.spec;
    const norm = loaded.normalized;
    const inner = norm.inner;
    const rig = new THREE.Object3D();
    rig.add(inner);

    loaded.scene.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; }
    });

    const box = norm.box;
    const longIdx = 0;
    const cMin = [box.min.x, box.min.y, box.min.z];
    const cMax = [box.max.x, box.max.y, box.max.z];
    const center = [0, 1, 2].map((i) => (cMin[i] + cMax[i]) / 2);
    const halfLong = (cMax[longIdx] - cMin[longIdx]) / 2;

    function anchorAt(frac) {
      const a = new THREE.Object3D();
      const p = [center[0], center[1], center[2]];
      p[longIdx] = center[longIdx] + frac * halfLong;
      a.position.set(p[0], p[1], p[2]);
      return a;
    }
    const gripAnchor = anchorAt(spec.anchors.gripFrac);
    const foreGripAnchor = anchorAt(spec.anchors.foreFrac);
    const muzzleAnchor = anchorAt(spec.anchors.muzzleFrac);
    inner.add(gripAnchor, foreGripAnchor, muzzleAnchor);

    let kick = 0;
    const _wsv = () => new THREE.Vector3();

    function placeOnHand(gunState = {}) {
      const grip = ST.grip3d.getGrip()[spec.key] || { pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 };
      const personGrip = ST.grip3d.getGrip().person;
      rig.updateWorldMatrix(true, false);
      const chain = 1 / Math.max(1e-6, rig.getWorldScale(_wsv()).x || 1e-6);
      const s = norm.scale * chain * (grip.scale || 1);
      inner.quaternion.copy(norm.rot);
      const g0 = gripAnchor.position.clone();
      const rotated = g0.clone().applyQuaternion(inner.quaternion).multiplyScalar(s);
      const reloadDrop = (gunState.reloadLerp || 0) * 0.08;
      const off = new THREE.Vector3(...(personGrip.handOffset || [0, 0, 0]))
        .add(new THREE.Vector3(grip.pos[0], grip.pos[1] - reloadDrop, grip.pos[2]))
        .multiplyScalar(chain);
      inner.position.copy(rotated.negate().add(off));
      const rot = [
        grip.rot[0] + kick * 14 - (gunState.reloadLerp || 0) * 18,
        grip.rot[1] + (gunState.reloadLerp || 0) * 14,
        grip.rot[2] + (gunState.boltDip || 0) * 18
      ];
      inner.quaternion.multiply(new THREE.Quaternion().setFromEuler(eulerDeg(rot)));
      inner.scale.setScalar(s);
    }

    function placeViewModel(vm = {}) {
      const view = ST.grip3d.getGrip().view;
      const sl = vm.scopeLerp || 0;
      const rel = vm.reloadLerp || 0;
      const swp = vm.swapLerp || 0;
      const bolt = vm.boltDip || 0;
      const bobAmt = (vm.movingSpeed || 0) > 0.2 ? 0.008 : 0;
      const bobX = Math.cos((vm.swayPhase || 0) * 0.5) * bobAmt;
      const bobY = Math.abs(Math.sin(vm.swayPhase || 0)) * bobAmt;

      // Smooth ADS pull-in toward eye center
      const px = THREE.MathUtils.lerp(view.pos[0], 0.0, sl) + bobX;
      const py = THREE.MathUtils.lerp(view.pos[1], -0.15, sl) - rel * 0.14 - swp * 0.18 + bobY;
      const pz = THREE.MathUtils.lerp(view.pos[2], -0.34, sl) + kick * 0.07;
      rig.position.set(px, py, pz);

      const rx = THREE.MathUtils.lerp(view.rot[0], 0, sl) + kick * 11 - rel * 24 - swp * 18;
      const ry = THREE.MathUtils.lerp(view.rot[1], 0, sl) + rel * 22;
      const rz = THREE.MathUtils.lerp(view.rot[2], 0, sl) + bolt * 20;
      rig.quaternion.setFromEuler(eulerDeg([rx, ry, rz]));

      inner.position.set(0, 0, 0);
      inner.quaternion.copy(norm.rot);
      inner.scale.setScalar(norm.scale);
    }

    return {
      key: spec.key, spec, rig, inner, loaded,
      gripAnchor, foreGripAnchor, muzzleAnchor,
      placeOnHand, placeViewModel,
      attachToHand(handBone) {
        if (rig.parent) rig.parent.remove(rig);
        handBone.add(rig);
        rig.position.set(0, 0, 0);
        rig.rotation.set(0, 0, 0);
      },
      attachToCamera(camera) {
        if (rig.parent) rig.parent.remove(rig);
        camera.add(rig);
      },
      detach() { if (rig.parent) rig.parent.remove(rig); },
      setKick(v) { kick = Math.max(kick, v); },
      decayKick(dt) { kick = Math.max(0, kick - dt * 6.5); },
      getKick() { return kick; },
      sourceUsed: loaded.sourceUsed
    };
  }

  ST.weapon3d = { create };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/world3d.js`
```javascript
/* ============================================================
   render/three3d/world3d.js — the 3D range world
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return { c, x: c.getContext('2d') };
  }

  function groundTexture() {
    const { c, x } = makeCanvas(256, 256);
    x.fillStyle = '#4c5742';
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const g = 40 + Math.random() * 60;
      x.fillStyle = `rgba(${g + 20},${g + 26},${g - 8},${0.16 + Math.random() * 0.2})`;
      const s = 1 + Math.random() * 3;
      x.fillRect(Math.random() * 256, Math.random() * 256, s, s);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(24, 48);
    return t;
  }

  function ringTexture() {
    const { c, x } = makeCanvas(128, 128);
    const cx = 64, cy = 64;
    const rings = [
      { r: 62, fill: '#e8e2d4', stroke: '#3c3c3c' },
      { r: 44, fill: '#c9502e', stroke: '#3c3c3c' },
      { r: 26, fill: '#e8e2d4', stroke: '#3c3c3c' },
      { r: 9,  fill: '#c9502e', stroke: '#3c3c3c' }
    ];
    for (const g of rings) {
      x.beginPath(); x.arc(cx, cy, g.r, 0, Math.PI * 2);
      x.fillStyle = g.fill; x.fill();
      x.lineWidth = 3; x.strokeStyle = g.stroke; x.stroke();
    }
    return new THREE.CanvasTexture(c);
  }

  function textTexture(txt, color) {
    const { c, x } = makeCanvas(128, 64);
    x.font = 'bold 34px sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = color || '#f0c268';
    x.fillText(txt, 64, 32);
    return new THREE.CanvasTexture(c);
  }

  function glowTexture(inner, outer) {
    const { c, x } = makeCanvas(128, 128);
    const g = x.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  function create() {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xa9c3da, 70, 340);

    const skyGeo = new THREE.SphereGeometry(480, 24, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color(0x3f6a9e) }, bottom: { value: new THREE.Color(0xd9e4ec) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h, 0.62)), 1.0); }'
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(255,244,214,0.95)', 'rgba(255,236,190,0)'),
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sun.position.set(55, 88, 275); sun.scale.set(60, 60, 1);
    scene.add(sun);

    scene.add(new THREE.HemisphereLight(0xbfd7ea, 0x4c5742, 0.85));
    const dir = new THREE.DirectionalLight(0xfff2d5, 1.1);
    dir.position.set(26, 60, 165);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.left = -14; dir.shadow.camera.right = 14;
    dir.shadow.camera.top = 14; dir.shadow.camera.bottom = -14;
    dir.shadow.camera.near = 1; dir.shadow.camera.far = 260;
    scene.add(dir, dir.target);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 760),
      new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, 180);
    ground.receiveShadow = true;
    scene.add(ground);

    const FAR = [
      { x: -96, h: 30, r: 58 }, { x: -55, h: 20, r: 46 }, { x: -8, h: 32, r: 62 },
      { x: 42, h: 24, r: 50 }, { x: 92, h: 36, r: 66 }
    ];
    const NEAR = [
      { x: -70, h: 20, r: 40 }, { x: -30, h: 13, r: 30 }, { x: 24, h: 22, r: 44 }, { x: 78, h: 26, r: 46 }
    ];
    function hills(list, z, color) {
      for (const hItem of list) {
        const m = new THREE.Mesh(
          new THREE.ConeGeometry(hItem.r, hItem.h, 7),
          new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true })
        );
        m.position.set(hItem.x, hItem.h / 2 - 2, z + (Math.random() - 0.5) * 8);
        scene.add(m);
      }
    }
    hills(FAR, 300, 0x8ba0b0);
    hills(NEAR, 238, 0x445242);

    // Ridge crest under Stage I skyline target (x: 11, yBase: 6.2, z: 165)
    const skyRidge = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 16, 6.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x445242, roughness: 1, flatShading: true })
    );
    skyRidge.position.set(11, 3.1, 165);
    skyRidge.receiveShadow = true;
    scene.add(skyRidge);

    function addBox(b, color) {
      const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color, roughness: 0.95 })
      );
      m.position.set((b.minX + b.maxX) / 2, h / 2, (b.minZ + b.maxZ) / 2);
      m.castShadow = true; m.receiveShadow = true;
      scene.add(m);
      return m;
    }
    for (const b of ST.COVER_BOXES) addBox(b, parseInt(b.color.slice(1), 16));
    const SIDE = [
      { x: -12, z: 105, w: 1.5, h: 1.6, d: 1.5, color: 0x6b533b },
      { x: 11,  z: 145, w: 1.8, h: 1.5, d: 1.6, color: 0x5c5850 },
      { x: -4.5, z: 96, w: 1.4, h: 1.3, d: 1.2, color: 0x6b533b },
      { x: 4.2,  z: 138, w: 1.5, h: 1.4, d: 1.3, color: 0x586153 }
    ];
    for (const p of SIDE) {
      addBox({ minX: p.x - p.w / 2, maxX: p.x + p.w / 2, minY: 0, maxY: p.h, minZ: p.z - p.d / 2, maxZ: p.z + p.d / 2 }, p.color);
    }

    for (let z = 50; z <= 300; z += 50) {
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(70, 0.5),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 })
      );
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(0, 0.02, z);
      scene.add(stripe);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: textTexture(z + 'm', '#f0c268'), transparent: true, depthTest: true
      }));
      label.position.set(18, 1.2, z);
      label.scale.set(4, 2, 1);
      scene.add(label);
    }

    const targetMatNormal = new THREE.MeshStandardMaterial({ color: 0xc9502e, roughness: 0.85 });
    const targetMatCamo   = new THREE.MeshStandardMaterial({ color: 0x4e5943, roughness: 0.95 });
    const targetMatLegs   = new THREE.MeshStandardMaterial({ color: 0x364252, roughness: 0.9 });
    const targetPlate     = new THREE.MeshStandardMaterial({ map: ringTexture(), roughness: 0.9, side: THREE.DoubleSide });

    const targetPool = [];

    function buildTarget(t) {
      const g = new THREE.Group();
      const s = t.scale || 1;
      const P = ST.SIM_PHYSICS;
      const legsMat = t.camo ? targetMatCamo : targetMatLegs;
      const bodyMat = t.camo ? targetMatCamo : targetMatNormal;
      const helmColor = t.helmet >= 3 ? 0x26292d : (t.helmet === 2 ? 0x5d6b56 : (t.helmet === 1 ? 0x8a7d65 : 0xd4aa88));
      const headMat = new THREE.MeshStandardMaterial({ color: helmColor, roughness: 0.82 });

      const legs = new THREE.Mesh(new THREE.BoxGeometry(2 * P.legHalfW * s, P.torsoMinY * s, 0.32 * s), legsMat);
      legs.position.y = (P.torsoMinY * s) / 2;
      const torso = new THREE.Mesh(new THREE.BoxGeometry(2 * P.torsoHalfW * s, (P.torsoMaxY - P.torsoMinY) * s, 0.34 * s), bodyMat);
      torso.position.y = (P.torsoMinY + P.torsoMaxY) / 2 * s;
      const head = new THREE.Mesh(new THREE.SphereGeometry(P.headRadius * s, 14, 10), headMat);
      head.position.y = P.headCenterY * s;

      g.add(legs, torso, head);
      if (!t.camo && !t.skyline) {
        const plate = new THREE.Mesh(new THREE.CircleGeometry(0.26 * s, 24), targetPlate);
        plate.position.set(0, P.headCenterY * s - 0.28, -0.19 * s);
        g.add(plate);
      }
      for (const m of [legs, torso, head]) m.castShadow = true;
      return { group: g, legs, torso, head, baseMat: bodyMat, id: t.id };
    }

    function syncTargets(state) {
      const list = state.targets || [];
      const ids = list.map((t) => t.id).join('|');
      if (syncTargets._ids !== ids) {
        syncTargets._ids = ids;
        for (const p of targetPool) scene.remove(p.group);
        targetPool.length = 0;
        for (const t of list) {
          const p = buildTarget(t);
          targetPool.push(p);
          scene.add(p.group);
        }
      }
      for (let i = 0; i < list.length; i++) {
        const t = list[i], p = targetPool[i];
        if (!p) continue;
        p.group.position.set(t.x, t.yBase, t.z);
        p.group.visible = !t.eliminated;
        if (t.knocked) {
          p.group.rotation.z = Math.PI / 2 * Math.min(1, t.knockTimer * 3);
          p.group.position.y = 0.3;
        } else {
          p.group.rotation.z = 0;
        }
        const flash = t.hitFlash || 0;
        const em = flash > 0 ? Math.min(1, flash * 4) : 0;
        if (em > 0 && !p.flashMat) {
          p.flashMat = p.baseMat.clone();
          p.flashMat.emissive = new THREE.Color(0xffffff);
        }
        p.torso.material = em > 0 ? p.flashMat : p.baseMat;
        if (p.flashMat) p.flashMat.emissiveIntensity = em;
      }
    }

    const tracerGroup = new THREE.Group();
    scene.add(tracerGroup);
    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xffe896, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    function syncTracers(projectiles) {
      while (tracerGroup.children.length < projectiles.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600 * 3), 3));
        const line = new THREE.Line(geo, tracerMat);
        line.frustumCulled = false;
        tracerGroup.add(line);
      }
      while (tracerGroup.children.length > projectiles.length) {
        tracerGroup.remove(tracerGroup.children[tracerGroup.children.length - 1]);
      }
      for (let i = 0; i < projectiles.length; i++) {
        const pts = projectiles[i].trajectory || [];
        const attr = tracerGroup.children[i].geometry.attributes.position;
        const n = Math.min(pts.length, 600);
        for (let j = 0; j < n; j++) {
          attr.array[j * 3] = pts[j].x;
          attr.array[j * 3 + 1] = pts[j].y;
          attr.array[j * 3 + 2] = pts[j].z;
        }
        attr.needsUpdate = true;
        tracerGroup.children[i].geometry.setDrawRange(0, Math.max(0, n));
        tracerGroup.children[i].visible = n > 1;
      }
    }

    const MAXP = 256;
    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    partGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    const points = new THREE.Points(partGeo, new THREE.PointsMaterial({
      size: 0.14, vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    }));
    points.frustumCulled = false;
    scene.add(points);
    const _col = new THREE.Color();
    function syncParticles(particles) {
      const n = Math.min(particles.length, MAXP);
      const pos = partGeo.attributes.position.array;
      const col = partGeo.attributes.color.array;
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
        _col.set(p.color || '#ffffff');
        col[i * 3] = _col.r; col[i * 3 + 1] = _col.g; col[i * 3 + 2] = _col.b;
      }
      partGeo.attributes.position.needsUpdate = true;
      partGeo.attributes.color.needsUpdate = true;
      partGeo.setDrawRange(0, n);
    }

    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(255,240,190,1)', 'rgba(255,150,40,0)'),
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true
    }));
    flash.scale.set(0.55, 0.55, 1);
    flash.visible = false;
    scene.add(flash);
    const flashLight = new THREE.PointLight(0xffc36b, 0, 9, 2);
    scene.add(flashLight);

    function setMuzzleFlash(on, worldPos) {
      flash.visible = !!on;
      flashLight.intensity = on ? 2.4 : 0;
      if (on && worldPos) {
        flash.position.copy(worldPos);
        flash.material.rotation = Math.random() * Math.PI * 2;
        flashLight.position.copy(worldPos);
      }
    }

    return { scene, syncTargets, syncTracers, syncParticles, setMuzzleFlash, sun, dir };
  }

  ST.world3d = { create };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/panel3d.js`
```javascript
/* ============================================================
   render/three3d/panel3d.js — the "3D Models" panel
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  const SRC_LABEL = {
    local: 'local file (assets/models)',
    internet: 'internet CDN (jsDelivr)'
  };

  const VEC_FIELDS = [
    ['person.rightWristTarget', 'R wrist target', -1.5, 1.5, 0.01, 'm'],
    ['person.rightHand.rot',    'R hand',         -180, 180, 1, '°'],
    ['person.leftHand.rot',     'L hand',         -180, 180, 1, '°'],
    ['person.handOffset',       'Wrist offset',   -0.4, 0.4, 0.005, 'm'],
    ['SR.pos',                  'SR pos',         -0.5, 0.5, 0.005, 'm'],
    ['SR.rot',                  'SR rot',         -180, 180, 1, '°'],
    ['AR.pos',                  'AR pos',         -0.5, 0.5, 0.005, 'm'],
    ['AR.rot',                  'AR rot',         -180, 180, 1, '°'],
    ['view.pos',                'View pos',       -1.2, 1.2, 0.01, 'm'],
    ['view.rot',                'View rot',       -180, 180, 1, '°']
  ];
  const SCALAR_FIELDS = [
    ['SR.scale', 'SR scale', 0.4, 2.2, 0.02, '×'],
    ['AR.scale', 'AR scale', 0.4, 2.2, 0.02, '×'],
    ['person.spineFollow', 'Spine follow', 0, 1.5, 0.05, '×']
  ];

  function getByPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
  function setByPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (typeof o[keys[i]] !== 'object' || o[keys[i]] === null) o[keys[i]] = {};
      o = o[keys[i]];
    }
    o[keys[keys.length - 1]] = value;
  }

  function makeSlider(container, field) {
    const [path, label, min, max, step, unit] = field;
    const row = document.createElement('label');
    row.className = 'p3-slider';
    const current = getByPath(ST.grip3d.getGrip(), path);
    if (Array.isArray(current)) {
      for (let axis = 0; axis < 3; axis++) {
        const wrap = document.createElement('span');
        wrap.className = 'p3-axis';
        const key = document.createElement('span');
        key.textContent = ['X', 'Y', 'Z'][axis];
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = current[axis];
        const val = document.createElement('span');
        val.className = 'p3-val';
        val.textContent = (+current[axis]).toFixed(Math.abs(step) < 1 ? 3 : 0) + unit;
        inp.addEventListener('input', () => {
          const vec = getByPath(ST.grip3d.getGrip(), path).slice();
          vec[axis] = parseFloat(inp.value);
          const patch = {};
          setByPath(patch, path, vec);
          ST.grip3d.setUserGrip(patch);
          val.textContent = (+inp.value).toFixed(Math.abs(step) < 1 ? 3 : 0) + unit;
        });
        wrap.append(key, inp, val);
        row.appendChild(wrap);
      }
      const cap = document.createElement('span');
      cap.className = 'p3-cap';
      cap.textContent = label;
      row.prepend(cap);
    } else {
      const cap = document.createElement('span');
      cap.className = 'p3-cap';
      cap.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = current;
      const val = document.createElement('span');
      val.className = 'p3-val';
      val.textContent = String(current) + unit;
      inp.addEventListener('input', () => {
        const patch = {};
        setByPath(patch, path, parseFloat(inp.value));
        ST.grip3d.setUserGrip(patch);
        val.textContent = inp.value + unit;
      });
      row.append(cap, inp, val);
    }
    container.appendChild(row);
  }

  function init() {
    const panel = document.getElementById('threePanel');
    if (!panel) return;
    const body = panel.querySelector('.p3-body');
    body.innerHTML = '';

    const status = document.createElement('div');
    status.className = 'p3-sec';
    status.innerHTML =
      '<div class="p3-title">Real 3D models</div>' +
      '<table class="p3-status"><tbody>' +
      '<tr><td>Person</td><td id="p3SrcPerson">' + (ST.three3d.active ? '' : 'loading…') + '</td></tr>' +
      '<tr><td>Sniper rifle</td><td id="p3SrcSR">' + (ST.three3d.active ? '' : 'loading…') + '</td></tr>' +
      '<tr><td>Assault rifle</td><td id="p3SrcAR">' + (ST.three3d.active ? '' : 'loading…') + '</td></tr>' +
      '<tr><td>Engine</td><td>three.js r147</td></tr>' +
      (ST.three3d.error ? '<tr><td colspan="2" class="p3-err">3D failed: ' +
        String(ST.three3d.error).replace(/[<>]/g, '') + ' — using 2D fallback</td></tr>' : '') +
      '</tbody></table>';
    body.appendChild(status);

    const render = document.createElement('div');
    render.className = 'p3-sec';
    render.innerHTML = '<div class="p3-title">Render</div>';
    const btnToggle = document.createElement('button');
    btnToggle.className = 'mini-btn accent'; btnToggle.id = 'p3BtnToggle'; btnToggle.type = 'button';
    btnToggle.textContent = ST.three3d.enabled ? '3D render: ON' : '3D render: OFF';
    btnToggle.addEventListener('click', () => { ST.three3d.toggle(); syncToggleState(); });
    render.appendChild(btnToggle);
    body.appendChild(render);

    const animSec = document.createElement('div');
    animSec.className = 'p3-sec';
    animSec.innerHTML = '<div class="p3-title">Person animation</div>';
    const animRow = document.createElement('div');
    animRow.className = 'p3-btnrow';
    for (const [kind, lbl] of [['auto', 'Auto'], ['idle', 'Idle'], ['walk', 'Walk'], ['run', 'Run'], ['tpose', 'T-pose']]) {
      const b = document.createElement('button');
      b.className = 'mini-btn' + (kind === 'auto' ? ' active' : '');
      b.type = 'button'; b.textContent = lbl;
      b.addEventListener('click', () => {
        const s = ST.three3d.getSoldier && ST.three3d.getSoldier();
        if (s) s.setPreview(kind === 'auto' ? null : kind);
        animRow.querySelectorAll('.mini-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      });
      animRow.appendChild(b);
    }
    animSec.appendChild(animRow);
    body.appendChild(animSec);

    const gripSec = document.createElement('div');
    gripSec.className = 'p3-sec';
    gripSec.innerHTML = '<div class="p3-title">Grip calibration</div>';
    const sliders = document.createElement('div');
    sliders.className = 'p3-sliders';
    for (let i = 0; i < VEC_FIELDS.length; i++) makeSlider(sliders, VEC_FIELDS[i]);
    for (let i = 0; i < SCALAR_FIELDS.length; i++) makeSlider(sliders, SCALAR_FIELDS[i]);
    gripSec.appendChild(sliders);

    const row = document.createElement('div');
    row.className = 'p3-btnrow';
    const btnReset = document.createElement('button');
    btnReset.className = 'mini-btn'; btnReset.type = 'button'; btnReset.textContent = 'Reset defaults';
    btnReset.addEventListener('click', () => {
      ST.grip3d.resetUserGrip();
      const open = panel.classList.contains('open');
      init();
      panel.classList.toggle('open', open);
      syncToggleState();
    });
    const btnExport = document.createElement('button');
    btnExport.className = 'mini-btn'; btnExport.type = 'button'; btnExport.textContent = 'Copy grip JSON';
    btnExport.addEventListener('click', () => {
      const json = ST.grip3d.exportGripJSON();
      if (navigator.clipboard) navigator.clipboard.writeText(json).catch(() => {});
    });
    row.append(btnReset, btnExport);
    gripSec.appendChild(row);
    body.appendChild(gripSec);

    if (!init._wired) {
      init._wired = true;
      const btnClose = panel.querySelector('.p3-close');
      if (btnClose) btnClose.addEventListener('click', () => panel.classList.remove('open'));
      const btnModels = document.getElementById('btnModels3D');
      if (btnModels) btnModels.addEventListener('click', () => panel.classList.toggle('open'));
      const btnTop3D = document.getElementById('btn3D');
      if (btnTop3D) btnTop3D.addEventListener('click', () => { ST.three3d.toggle(); syncToggleState(); });
    }

    function syncToggleState() {
      const b = document.getElementById('p3BtnToggle');
      if (b) b.textContent = ST.three3d.enabled ? '3D render: ON' : '3D render: OFF';
      const tb = document.getElementById('btn3D');
      if (tb) {
        tb.textContent = ST.three3d.enabled ? '3D' : '2D';
        tb.classList.toggle('primary', ST.three3d.enabled);
      }
    }

    ST.panel3d = {
      onProgress(key, tag, loaded, total) {
        const c = document.getElementById(key === 'person' ? 'p3SrcPerson' : (key === 'SR' ? 'p3SrcSR' : 'p3SrcAR'));
        if (c) {
          c.textContent = tag === 'internet' ? 'internet CDN…' : 'local…';
          if (loaded && total) c.title = (loaded / 1024 | 0) + ' / ' + (total / 1024 | 0) + ' KB';
        }
      },
      onReady(models) {
        const set = (id, v) => { const c = document.getElementById(id); if (c) c.textContent = SRC_LABEL[v] || v; };
        set('p3SrcPerson', models.person.sourceUsed);
        set('p3SrcSR', models.SR.sourceUsed);
        set('p3SrcAR', models.AR.sourceUsed);
      },
      syncToggleState
    };
    syncToggleState();
  }

  window.addEventListener('DOMContentLoaded', () => { init(); });
  if (document.readyState !== 'loading') init();
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/three3d/main3d.js`
```javascript
/* ============================================================
   render/three3d/main3d.js — boots 3D layer & drives animations
   from simulation state (ADS, recoil kick, bolt roll, reload)
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const P = ST.SIM_PHYSICS;

  ST.three3d = {
    active: false, enabled: true, error: null,
    stats: { fps: 0, frames: 0, sourcePerson: '', sourceSR: '', sourceAR: '' },
    toggle() {
      this.enabled = !this.enabled;
      if (ST.panel3d && ST.panel3d.syncToggleState) ST.panel3d.syncToggleState();
    }
  };

  let renderer = null, world = null, soldier = null, camera = null, weapons = null;
  let lastFlashTimer = 0, lastWeaponKey = null, lastMode = null;
  let canvasW = 0, canvasH = 0;
  const tmpA = () => new THREE.Vector3();
  const tmpB = () => new THREE.Vector3();

  function boot() {
    const canvas = document.getElementById('glCanvas');
    if (!canvas || !window.WebGLRenderingContext) {
      ST.three3d.error = 'WebGL unavailable';
      return Promise.resolve(null);
    }

    return ST.loader3d.loadModels((key, tag, ev) => {
      if (ST.panel3d && ST.panel3d.onProgress) {
        ST.panel3d.onProgress(key, tag, ev && ev.loaded, ev && ev.total);
      }
    }).then((models) => {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if