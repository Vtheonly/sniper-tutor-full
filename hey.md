### `js/sim/ballistics.js`
```javascript
/* ============================================================
   sim/ballistics.js — pure illustrative ballistic & damage math
   (shared by the guides, the sim and the Node unit tests)
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  function flightTime(d, v) { return d / v; }
  function dropDistance(d, v, g) { return 0.5 * g * Math.pow(flightTime(d, v), 2); }
  function leadDistance(targetSpeed, d, v) { return targetSpeed * flightTime(d, v); }

  /*
   * Illustrative damage model (NOT PUBG Mobile's real table).
   * SR = bolt-action sniper, AR = automatic rifle.
   */
  function computeDamage(isSR, zone, helmet, vest) {
    if (!isSR) return zone === 'HEAD' ? 36 : 19;
    if (zone === 'HEAD') return helmet >= 3 ? 82 : 108;
    if (zone === 'BODY') return vest >= 3 ? 46 : (vest >= 2 ? 55 : 70);
    return 38;
  }

  ST.ballistics = { flightTime, dropDistance, leadDistance, computeDamage };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/sim/physics.js`
```javascript
/* ============================================================
   sim/physics.js — camera basis, effective FOV, muzzle position,
   aim & cover blockage
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp, lerp, easeOutCubic, easeInOutCubic, cross3, normalize3 } = ST.math;
  const P = ST.SIM_PHYSICS;

  function getPlayerEyeHeight() {
    return lerp(P.eyeStand, P.eyeCrouch, ST.state.player.crouchLerp);
  }

  function getEffectiveFov() {
    const s = ST.state;
    const tZoom = easeInOutCubic(s.scopeLerp);
    return lerp(ST.SCOPE_FOV[1], ST.SCOPE_FOV[s.scopeMag], tZoom);
  }

  function getMuzzleWorldPos() {
    const state = ST.state;
    const y = state.player.yaw + state.recoil.yawOffset;
    const fx = Math.sin(y), fz = Math.cos(y), rx = -Math.cos(y), rz = Math.sin(y);
    const eyeY = getPlayerEyeHeight();
    const lx = state.player.leanLerp * P.leanOffsetX;
    const ly = Math.abs(state.player.leanLerp) * P.leanOffsetY;
    return {
      x: state.player.x + rx * (0.14 + lx) + fx * 0.58,
      y: eyeY - 0.13 + ly,
      z: state.player.z + rz * (0.14 + lx) + fz * 0.58
    };
  }

  function getCameraBasis() {
    const state = ST.state;
    const yaw = state.player.yaw + state.recoil.yawOffset;
    const sway = (state.player.movingSpeed > 0.1 && state.scopeLerp > 0.25)
      ? Math.sin(state.player.swayPhase) * 0.0028 * state.scopeLerp
      : 0;
    const pitch = state.player.pitch + state.recoil.pitchOffset + sway;
    const cosP = Math.cos(pitch);
    const forward = { x: Math.sin(yaw) * cosP, y: Math.sin(pitch), z: Math.cos(yaw) * cosP };
    const right = normalize3(cross3(forward, { x: 0, y: 1, z: 0 }));
    const up = cross3(right, forward);
    const eyeY = getPlayerEyeHeight();
    const lx = state.player.leanLerp * P.leanOffsetX;
    const ly = Math.abs(state.player.leanLerp) * P.leanOffsetY;
    const headPos = { x: state.player.x + right.x * lx, y: eyeY + ly, z: state.player.z + right.z * lx };

    const eyeCam = {
      x: headPos.x + right.x * 0.08 + forward.x * 0.18,
      y: headPos.y + 0.02,
      z: headPos.z + right.z * 0.08 + forward.z * 0.18
    };
    const tppCam = {
      x: headPos.x + right.x * P.tppCamRight - forward.x * P.tppCamBack,
      y: Math.max(0.45, headPos.y + P.tppCamUp - forward.y * 0.35),
      z: Math.max(-3.6, headPos.z + right.z * P.tppCamRight - forward.z * P.tppCamBack)
    };
    const fppBlend = state.viewMode === 'FPP' ? 1 : easeOutCubic(state.scopeLerp);
    const camPos = {
      x: lerp(tppCam.x, eyeCam.x, fppBlend),
      y: lerp(tppCam.y, eyeCam.y, fppBlend),
      z: lerp(tppCam.z, eyeCam.z, fppBlend)
    };
    return { camPos, headPos, forward, right, up };
  }

  function computeAimAndBlockage() {
    const state = ST.state;
    const basis = getCameraBasis();
    const muzzle = getMuzzleWorldPos();
    const camFar = {
      x: basis.camPos.x + basis.forward.x * 340,
      y: basis.camPos.y + basis.forward.y * 340,
      z: basis.camPos.z + basis.forward.z * 340
    };
    let camHit = null;
    for (const box of ST.COVER_BOXES) {
      const hit = ST.math.segmentIntersectsAABB(basis.camPos, camFar, box);
      if (hit && (!camHit || hit.t < camHit.t)) camHit = hit;
    }
    const aimWorldPoint = camHit ? camHit.point : camFar;
    let muzzleBlocked = null;
    for (const box of ST.COVER_BOXES) {
      const hit = ST.math.segmentIntersectsAABB(muzzle, aimWorldPoint, box);
      if (hit && (!muzzleBlocked || hit.t < muzzleBlocked.t)) muzzleBlocked = { ...hit, box };
    }
    state.sightBlocked = !!muzzleBlocked;
    const aimVec = normalize3({
      x: aimWorldPoint.x - muzzle.x,
      y: aimWorldPoint.y - muzzle.y,
      z: aimWorldPoint.z - muzzle.z
    });
    return { basis, muzzle, aimVec, muzzleBlocked };
  }

  function findNearestActiveTarget() {
    let best = null, bestErr = Infinity;
    for (const t of ST.state.targets) {
      if (t.eliminated) continue;
      const err = angularErrorDegToTarget(t);
      if (err < bestErr) { bestErr = err; best = t; }
    }
    return best;
  }

  function angularErrorDegToTarget(t) {
    const basis = getCameraBasis();
    const toT = normalize3({
      x: t.x - basis.camPos.x,
      y: (t.yBase + 1.35) - basis.camPos.y,
      z: t.z - basis.camPos.z
    });
    const dot = clamp(basis.forward.x * toT.x + basis.forward.y * toT.y + basis.forward.z * toT.z, -1, 1);
    return (Math.acos(dot) * 180) / Math.PI;
  }

  ST.sim = ST.sim || {};
  ST.sim.getPlayerEyeHeight = getPlayerEyeHeight;
  ST.sim.getEffectiveFov = getEffectiveFov;
  ST.sim.getMuzzleWorldPos = getMuzzleWorldPos;
  ST.sim.getCameraBasis = getCameraBasis;
  ST.sim.computeAimAndBlockage = computeAimAndBlockage;
  ST.sim.findNearestActiveTarget = findNearestActiveTarget;
  ST.sim.angularErrorDegToTarget = angularErrorDegToTarget;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/sim/targets.js`
```javascript
/* ============================================================
   sim/targets.js — target creation, motion patterns, hit tests
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { segmentIntersectsAABB, segmentSphereHit } = ST.math;
  const { computeDamage } = ST.ballistics;

  function makeTarget(o) {
    return {
      id: o.id, baseX: o.x, x: o.x, yBase: o.yBase || 0, z: o.z, baseZ: o.z,
      mode: o.mode || 'stationary', speed: o.speed || 4.8,
      rangeX: o.rangeX || 7, rangeZ: o.rangeZ || 18,
      scale: o.scale || 1.0, helmet: o.helmet ?? 2, vest: o.vest ?? 2,
      hp: 100, maxHp: 100, knocked: false, eliminated: false, knockTimer: 0,
      dir: 1, randTimer: 1.2, skyline: !!o.skyline, camo: !!o.camo,
      squadMate: !!o.squadMate, label: o.label || 'Target',
      hitFlash: 0, stridePhase: Math.random() * Math.PI * 2
    };
  }

  function setDropDistance(s, dist) {
    s.targets = [makeTarget({ id: 'tDrop', x: 0, z: dist, mode: 'stationary', helmet: 2, vest: 2, label: `Target (${dist}m)` })];
    s.lastShotReplay = null; s.replayActive = false;
  }

  function setMovingPattern(s, pattern) {
    s.stageMeta.pattern = pattern;
    if (pattern === 'sideways') {
      s.targets = [makeTarget({ id: 'tMov', x: -5, z: 180, mode: 'sideways', speed: 5.5, rangeX: 8.5, label: 'Sideways Runner (180m)' })];
    } else if (pattern === 'toward') {
      s.targets = [makeTarget({ id: 'tMov', x: 0.6, z: 145, mode: 'toward', speed: 5.2, rangeZ: 34, label: 'Toward/Away (145m)' })];
    } else if (pattern === 'patrol') {
      s.targets = [makeTarget({ id: 'tMov', x: -4, z: 165, mode: 'patrol', speed: 4.5, rangeX: 7, label: 'Patrol Route (165m)' })];
    } else {
      s.targets = [makeTarget({ id: 'tMov', x: 0, z: 170, mode: 'random', speed: 5.2, rangeX: 8, label: 'Random Zig-Zag (170m)' })];
    }
    s.lastShotReplay = null; s.replayActive = false;
  }

  function checkTargetSegmentHit(p0, p1, t) {
    const s = t.scale;
    const P = ST.SIM_PHYSICS;
    const hY = t.yBase + (t.knocked ? 0.45 : P.headCenterY * s);
    const headHit = segmentSphereHit(p0, p1, { x: t.x, y: hY, z: t.z }, P.headRadius * s);
    if (headHit) return { zone: 'HEAD', point: headHit };
    const torsoHit = segmentIntersectsAABB(p0, p1, {
      minX: t.x - P.torsoHalfW * s, maxX: t.x + P.torsoHalfW * s,
      minY: t.yBase + (t.knocked ? 0.05 : P.torsoMinY * s), maxY: t.yBase + (t.knocked ? 0.55 : P.torsoMaxY * s),
      minZ: t.z - 0.22 * s, maxZ: t.z + 0.22 * s
    });
    if (torsoHit) return { zone: 'BODY', point: torsoHit.point };
    if (!t.knocked) {
      const legHit = segmentIntersectsAABB(p0, p1, {
        minX: t.x - P.legHalfW * s, maxX: t.x + P.legHalfW * s,
        minY: t.yBase, maxY: t.yBase + P.torsoMinY * s,
        minZ: t.z - 0.20 * s, maxZ: t.z + 0.20 * s
      });
      if (legHit) return { zone: 'LEGS', point: legHit.point };
    }
    return null;
  }

  function applyDamageToTarget(proj, target, hitZone) {
    const dmg = computeDamage(proj.isSR, hitZone.zone, target.helmet, target.vest);
    target.hp = Math.max(0, target.hp - dmg);
    if (target.hp <= 0) {
      if (target.squadMate && !target.knocked) { target.knocked = true; target.hp = 100; }
      else target.eliminated = true;
    }
    if (ST.state.stageIndex === 9 && proj.isSR) {
      ST.state.challengeStats.hits++;
      if (hitZone.zone === 'HEAD') ST.state.challengeStats.headshots++;
    }
    ST.audio.playHit(hitZone.zone);
    ST.sim.spawnHitEffects(hitZone.point, dmg, hitZone.zone);
    ST.ui.finalizeShotOutcome(proj, { hit: true, zone: hitZone.zone, damage: dmg, target, point: hitZone.point });
  }

  function stepTargetMotion(dt) {
    const state = ST.state;
    if (!state.targetRunning) {
      for (const t of state.targets) if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dt);
      return;
    }
    for (const t of state.targets) {
      if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dt);
      if (t.eliminated) continue;
      if (t.knocked) {
        t.knockTimer += dt; t.x += 0.7 * dt;
        if (t.knockTimer > 6.5) t.eliminated = true;
        continue;
      }
      t.stridePhase += dt * t.speed * 2.1;
      if (t.mode === 'sideways' || t.mode === 'patrol') {
        t.x += t.dir * t.speed * dt;
        if (t.x > t.baseX + t.rangeX) { t.x = t.baseX + t.rangeX; t.dir = -1; }
        if (t.x < t.baseX - t.rangeX) { t.x = t.baseX - t.rangeX; t.dir = 1; }
      } else if (t.mode === 'toward') {
        t.z += t.dir * t.speed * dt;
        if (t.z > t.baseZ + t.rangeZ) { t.z = t.baseZ + t.rangeZ; t.dir = -1; }
        if (t.z < t.baseZ - t.rangeZ) { t.z = t.baseZ - t.rangeZ; t.dir = 1; }
      } else if (t.mode === 'random') {
        t.randTimer -= dt;
        if (t.randTimer <= 0) { t.dir = Math.random() < 0.5 ? -1 : 1; t.randTimer = 0.45 + Math.random() * 0.75; }
        t.x += t.dir * t.speed * dt;
        if (t.x > t.baseX + t.rangeX) { t.x = t.baseX + t.rangeX; t.dir = -1; }
        if (t.x < t.baseX - t.rangeX) { t.x = t.baseX - t.rangeX; t.dir = 1; }
      }
    }
  }

  ST.sim = ST.sim || {};
  ST.sim.makeTarget = makeTarget;
  ST.sim.setDropDistance = setDropDistance;
  ST.sim.setMovingPattern = setMovingPattern;
  ST.sim.checkTargetSegmentHit = checkTargetSegmentHit;
  ST.sim.applyDamageToTarget = applyDamageToTarget;
  ST.sim.stepTargetMotion = stepTargetMotion;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/sim/player.js`
```javascript
/* ============================================================
   sim/player.js — player movement, crouch/lean, smooth ADS,
   recoil recovery, bolt follow-through, reload & weapon swap
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp, lerp } = ST.math;
  const P = ST.SIM_PHYSICS;

  function startReload(isAuto = false) {
    const s = ST.state;
    const w = s.weapon;
    if (s.reloadTimer > 0) return;
    if (s.ammo[w] >= s.maxAmmo[w]) return;
    s.scoped = false;
    s.releaseArmed = false;
    s.releaseUnscopeTimer = 0;
    s.followThroughTimer = 0;
    s.boltCooldown = 0;
    s.reloadDuration = w === 'SR' ? P.srReloadTime : P.arReloadTime;
    s.reloadTimer = s.reloadDuration;
    ST.audio.playReloadStart();
    if (!isAuto) {
      ST.ui.showFeedback('good', 'Reloading', `Inserting fresh ${w === 'SR' ? '5-round sniper' : '30-round AR'} magazine...`);
    }
    ST.ui.applyHudLayout();
    ST.ui.updateHudStatus();
  }

  function switchWeapon() {
    const s = ST.state;
    if (!s.features.weaponSwitch && !s.hudEditing) return;
    if (s.releaseArmed) ST.input.cancelReleaseShot(true);
    s.reloadTimer = 0;
    s.reloadDuration = 0;
    s.followThroughTimer = 0;
    s.boltCooldown = 0;
    s.releaseUnscopeTimer = 0;
    s.weapon = s.weapon === 'SR' ? 'AR' : 'SR';
    if (s.weapon === 'AR' && s.scopeMag === 8) s.scopeMag = 4;
    s.scoped = false;
    s.swapTimer = P.swapTime;
    ST.audio.playSwap();
    ST.ui.updateHudStatus();
    ST.ui.updatePcHints();
  }

  function healPlayer() {
    const s = ST.state;
    if (!s.features.heal && !s.hudEditing) return;
    if (s.player.hp < 100 && s.player.healTimer <= 0) {
      s.player.healTimer = 1.4;
      ST.ui.showFeedback('good', 'Healing Behind Cover', 'Restoring HP to 100 before re-challenging...');
    }
  }

  function stepPlayer(dt) {
    const state = ST.state;
    const player = state.player;

    if (player.healTimer > 0) {
      player.healTimer -= dt;
      if (player.healTimer <= 0) {
        player.healTimer = 0; player.hp = 100;
        ST.ui.updateHudStatus();
        ST.ui.showFeedback('good', 'Healed to 100 HP', 'Health restored—ready to peek from a fresh cover angle.');
      }
    }

    if (state.swapTimer > 0) state.swapTimer = Math.max(0, state.swapTimer - dt);

    if (state.followThroughTimer > 0) {
      state.followThroughTimer -= dt;
      if (state.followThroughTimer <= 0) {
        state.followThroughTimer = 0;
        if (state.weapon === 'SR' && state.ammo.SR === 0 && state.reloadTimer <= 0) {
          startReload(true);
        } else if (state.weapon === 'SR' && state.boltCooldown > 0 && !state.boltSoundPlayed) {
          state.boltSoundPlayed = true;
          ST.audio.playBolt();
        }
      }
    }

    if (state.boltCooldown > 0) {
      state.boltCooldown = Math.max(0, state.boltCooldown - dt);
    }
    if (state.arCooldown > 0) {
      state.arCooldown = Math.max(0, state.arCooldown - dt);
    }

    if (state.releaseUnscopeTimer > 0) {
      state.releaseUnscopeTimer -= dt;
      if (state.releaseUnscopeTimer <= 0) {
        state.releaseUnscopeTimer = 0;
        if (!state.releaseArmed && state.fireMode === 'release') {
          state.scoped = false;
          ST.ui.updateHudStatus();
        }
      }
    }

    if (state.reloadTimer > 0) {
      state.reloadTimer -= dt;
      if (state.reloadTimer <= 0) {
        state.reloadTimer = 0;
        state.reloadDuration = 0;
        state.ammo[state.weapon] = state.maxAmmo[state.weapon];
        ST.audio.playReloadDone();
        ST.ui.updateHudStatus();
      }
    }

    // Smooth ADS scope interpolation
    const adsTarget = (state.scoped && state.reloadTimer <= 0 && state.swapTimer <= 0) ? 1 : 0;
    const adsRate = state.weapon === 'SR' ? P.srAdsSpeed : P.arAdsSpeed;
    state.scopeLerp = lerp(state.scopeLerp, adsTarget, 1 - Math.exp(-adsRate * 1.45 * dt));
    if (Math.abs(state.scopeLerp - adsTarget) < 0.004) state.scopeLerp = adsTarget;

    // Recoil spring recovery
    state.recoil.pitchOffset *= Math.exp(-dt * 11);
    state.recoil.yawOffset *= Math.exp(-dt * 11);
    if (Math.abs(state.recoil.pitchOffset) < 1e-5) state.recoil.pitchOffset = 0;
    if (Math.abs(state.recoil.yawOffset) < 1e-5) state.recoil.yawOffset = 0;
    state.recoil.visualKick = Math.max(0, state.recoil.visualKick - dt * 6.5);
    if (state.arCooldown <= 0) {
      state.recoil.bloom = Math.max(0, state.recoil.bloom - dt * 2.5);
    }

    player.crouchLerp = lerp(player.crouchLerp, player.crouched ? 1 : 0, Math.min(1, dt * 12));
    player.leanLerp = lerp(player.leanLerp, player.lean, Math.min(1, dt * 14));

    const moveSpd = (player.crouched ? 2.4 : 4.2) * (state.scopeLerp > 0.4 ? 0.55 : 1.0);
    const mv = ST.input.getMoveVector();
    const mag = Math.hypot(mv.x, mv.y);
    player.movingSpeed = mag * moveSpd;
    if (mag > 0.05) {
      player.swayPhase += dt * 9;
      const y = player.yaw, fx = Math.sin(y), fz = Math.cos(y), rx = -Math.cos(y), rz = Math.sin(y);
      player.x = clamp(player.x + (rx * mv.x + fx * mv.y) * moveSpd * dt, -5.2, 5.2);
      player.z = clamp(player.z + (rz * mv.x + fz * mv.y) * moveSpd * dt, -2.6, 1.55);
    }

    // Mirror keyboard movement onto the simulated phone joystick knob
    if (ST.input.isKeyboardMoving && ST.input.isKeyboardMoving()) {
      const k = ST.el.joyKnob;
      if (k) {
        const len = Math.hypot(mv.x, mv.y) || 1;
        const nx = mv.x / Math.max(1, len), ny = mv.y / Math.max(1, len);
        k.style.transform = `translate(${(nx * 20).toFixed(1)}px, ${(-ny * 20).toFixed(1)}px)`;
      }
    }
  }

  ST.sim = ST.sim || {};
  ST.sim.startReload = startReload;
  ST.sim.switchWeapon = switchWeapon;
  ST.sim.healPlayer = healPlayer;
  ST.sim.stepPlayer = stepPlayer;
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/sim/projectiles.js`
```javascript
/* ============================================================
   sim/projectiles.js — firing, recoil impulse, bullet physics,
   collisions, particles and hit effects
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

    if (isSR) {
      if (state.boltCooldown > 0) return;
    } else {
      if (state.arCooldown > 0) return;
    }

    // Compute exact aim BEFORE applying shot recoil so bullets land on reticle
    const { muzzle, aimVec, muzzleBlocked } = ST.sim.computeAimAndBlockage();
    const speed = isSR ? P.muzzleSpeedSR : P.arSpeed;

    const hipSpread = isSR ? 0.028 : (0.014 + state.recoil.bloom * 0.022);
    const movePenalty = state.player.movingSpeed > 0.35 ? (isSR ? 0.012 : 0.008) : 0;
    const adsClean = clamp((state.scopeLerp - 0.15) / 0.70, 0, 1);
    const spread = (hipSpread + movePenalty) * (1 - adsClean);

    let dir = { ...aimVec };
    if (spread > 0.0005) {
      dir = normalize3({
        x: dir.x + (Math.random() - 0.5) * spread,
        y: dir.y + (Math.random() - 0.5) * spread,
        z: dir.z
      });
    }

    state.ammo[state.weapon] = Math.max(0, state.ammo[state.weapon] - 1);
    state.muzzleFlashTimer = state.suppressor ? 0.03 : 0.12;
    ST.audio.playShot(isSR, state.suppressor);

    // Responsive stance-aware recoil
    const stanceMult = (state.player.crouched ? 0.78 : 1.0) * (state.player.lean !== 0 ? 0.92 : 1.0);
    if (isSR) {
      state.recoil.pitchOffset += 0.024 * stanceMult;
      state.recoil.yawOffset += (Math.random() - 0.5) * 0.005 * stanceMult;
      state.recoil.visualKick = 1.0;
      state.player.pitch = clamp(state.player.pitch + 0.0015 * stanceMult, -0.42, 0.45);
      state.followThroughTimer = P.srFollowThrough;
      if (state.ammo.SR > 0) {
        state.boltCooldown = P.srBoltCycle;
        state.boltSoundPlayed = false;
      }
    } else {
      state.player.pitch = clamp(state.player.pitch + (0.0085 + state.recoil.bloom * 0.004) * stanceMult, -0.42, 0.45);
      state.player.yaw = clamp(state.player.yaw + (Math.random() - 0.5) * 0.0045 * stanceMult, -1.15, 1.15);
      state.recoil.pitchOffset += 0.007 * stanceMult;
      state.recoil.visualKick = 0.72;
      state.recoil.bloom = clamp(state.recoil.bloom + 0.16, 0, 1);
      state.arCooldown = P.arFireRate;
      if (state.ammo.AR === 0) ST.sim.startReload(true);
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
      wasScoped: state.scopeLerp > 0.55,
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
   lessons/stages-a-e.js — lesson stages A..E
   PC simulator inputs are clearly separated from the PUBG Mobile
   phone gameplay controls & concepts being taught.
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
      shortAction: 'PC: Click range to aim with Mouse → Right-Click (F) to Scope → Left-Click (Space) to Fire at 75m target.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMode = 'tap'; s.scopeMag = 4; s.scoped = false;
        s.suppressor = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: 0.2, z: 75, mode: 'stationary', scale: 1.22, helmet: 0, vest: 0, label: 'Beginner Target (75m)' })];
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Verified Mechanics</span><span class="ep-tag ep-beginner">Phone Gameplay</span></div>
          <h3>📱 On Your Phone (PUBG Mobile)</h3>
          <ul>
            <li><strong>Left Thumb (Movement Stick):</strong> Walks your character left/right/forward without turning where you look.</li>
            <li><strong>Right Thumb (Camera Drag):</strong> Swiping open screen rotates your aim direction.</li>
            <li><strong>Normal Crosshair vs. Scoped Reticle:</strong> Unscoped hipfire uses wide bars and sprays inaccurately. <strong>ADS (Aim Down Sights)</strong> opens your scope to show the precise <strong>reticle</strong> inside zoomed glass.</li>
            <li><strong>Bolt-Action Rifle &amp; Reloading:</strong> Fires one strong bullet at a time, cycles the bolt between shots, and reloads a fresh magazine when empty. If the reticle sits off-target when fired, the shot misses.</li>
          </ul>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Operating This PC Simulator</h3>
          <ul>
            <li><strong>Aim:</strong> Click the open range to lock your mouse and aim smoothly (press <strong>Esc</strong> anytime to free the cursor, or press <strong>M</strong> for Click-and-Drag mode).</li>
            <li><strong>Scope (ADS):</strong> <strong>Right-Click</strong> or <strong>F</strong>.</li>
            <li><strong>Fire / Reload / Move:</strong> <strong>Left-Click</strong> or <strong>Space</strong> to shoot · <strong>R</strong> to reload · <strong>W/A/S/D</strong> to walk.</li>
          </ul>
          <p class="sheet-note">Watch the semi-transparent Phone HUD buttons light up as you press PC keys so you connect each action to its phone thumb/finger position.</p>
        </div>`
    },
    {
      id: 'B', title: 'Crosshair Placement Before Scoping',
      shortAction: 'PC: Click Spawn Off-Angle → align unscoped crosshair near target BEFORE Right-Click (F) Scoping.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: -0.38, pitch: 0.015, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: 1.5, z: 110, mode: 'stationary', helmet: 1, vest: 1, label: 'Target (110m)' })];
        s.stageMeta = { lastPreScopeErrDeg: null };
      },
      quickControls(s, c) {
        addQuickBtn(c, 'Spawn Off-Angle Trial', () => {
          s.scoped = false;
          s.player.yaw = (Math.random() < 0.5 ? -1 : 1) * (0.33 + Math.random() * 0.14);
          s.player.pitch = (Math.random() - 0.5) * 0.03;
          ST.ui.updateHudStatus();
          ST.ui.showFeedback('warn', 'Off-Angle Trial Ready', 'Notice how far away you are looking. Align your unscoped crosshair near the target BEFORE pressing Right-Click (F) to scope.');
        });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (Zendex)</span><span class="ep-tag ep-verified">Phone Gameplay</span></div>
          <h3>📱 On Your Phone: Pre-Align Before Opening Your Scope</h3>
          <p>An <strong>8x scope</strong> shrinks your field of view dramatically. On a phone screen, opening your scope while facing 20° away forces a slow, awkward thumb drag across zoomed glass just to find the enemy.</p>
          <p><strong>Zendex's beginner rule:</strong> Sweep with your right thumb so the normal unscoped crosshair sits near the enemy <em>first</em>, then tap <strong>SCOPE</strong>. Your 8x reticle opens right beside the target and only needs a tiny fingertip micro-correction.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Practice Drill on PC</h3>
          <p>Click <strong>Spawn Off-Angle Trial</strong>, then compare scoping immediately with <strong>Right-Click / F</strong> versus aiming the normal crosshair near the target first. The simulator reports your exact <strong>pre-scope angle error</strong> (&gt;15° vs &lt;3°).</p>
        </div>`
    },
    {
      id: 'C', title: 'Sensitivity & Calibration',
      shortAction: 'PC: Snap Left ↔ Right targets (100m) while comparing Low 18%, Mid 60%, and High 185% sensitivity.',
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
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Verified Phone Categories</span><span class="ep-tag ep-beginner">Phone Calibration</span></div>
          <h3>📱 On Your Phone: Camera vs. ADS vs. Gyroscope</h3>
          <ul>
            <li><strong>Camera Sensitivity:</strong> Turn speed on your phone when dragging <em>without</em> pressing Fire.</li>
            <li><strong>ADS Sensitivity:</strong> Aim drag speed <em>while holding Fire</em> (used during AR sprays or while holding Release-mode Fire).</li>
            <li><strong>Gyroscope Sensitivity:</strong> Tilting your phone to make fine aim corrections (<em>Off</em>, <em>Scope On</em>, or <em>Always On</em>).</li>
          </ul>
          <p><strong>Why there is no universal "best" code:</strong> Phone screen widths and thumb lengths differ. Instead of copying pro codes, calibrate on your phone in PUBG Mobile's Training Grounds using a repeatable flick test.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Feeling the Principle on PC</h3>
          <p>PC mouse DPI differs from a phone touchscreen, so use this drill to feel <strong>under-sensitivity vs. over-sensitivity</strong>:</p>
          <ol>
            <li>Try <strong>Low 18%</strong>: wide mouse sweeps barely reach across to the other target.</li>
            <li>Try <strong>High 185%</strong>: tiny nudges overshoot right past the head.</li>
            <li>Find the middle ground where one smooth movement lands on target—then repeat that exact drill with your thumb/gyro on your phone!</li>
          </ol>
        </div>`
    },
    {
      id: 'D', title: 'Tap vs. Release Firing',
      shortAction: 'PC: Try Tap vs Release. In Release: HOLD Left-Click (or Space) to scope & aim, RELEASE to fire (Right-Click / X cancels).',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'release'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: true, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: 1.6, z: 110, mode: 'stationary', helmet: 1, vest: 1, label: 'Target (110m)' })];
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
          <div class="tag-row"><span class="ep-tag ep-verified">Phone Settings</span><span class="ep-tag ep-creator">Zendex</span></div>
          <h3>📱 On Your Phone: Scope Mode vs. Firing Mode</h3>
          <p><strong>Scope Mode</strong> (<em>Tap</em>, <em>Hold</em>, or <em>Mixed</em>) and <strong>Bolt-Action Firing Mode</strong> (<em>Tap</em> vs. <em>Release</em>) are two separate PUBG Mobile settings.</p>
          <ul>
            <li><strong>Tap Mode:</strong> Tap Scope with one finger, settle aim, tap Fire. Easiest for calm 2-thumb beginners.</li>
            <li><strong>Release Mode:</strong> Press &amp; hold Fire to open scope automatically, drag onto the head, and lift your finger to shoot.</li>
          </ul>
          <p><strong>Quickscoping</strong> (rapid hold-and-release snaps) is an optional later skill—master deliberate accuracy first.</p>
        </div>
        <div class="guide-block pc-box">
          <div class="tag-row"><span class="ep-tag ep-sim">Simulator Convenience</span></div>
          <h3>🖥️ Testing Both Modes on PC</h3>
          <p>In <strong>Release Mode</strong>, hold <strong>Left-Click</strong> (or <strong>Space</strong>) to arm and scope, aim with your mouse, and release to fire. Press <strong>Right-Click</strong>, <strong>X</strong>, or <strong>V</strong> (weapon swap) while holding to cancel without firing. (The <strong>✕ CANCEL SHOT</strong> button is a simulator convenience; on your phone, players swap weapons or tap the opposite trigger to cancel.)</p>
        </div>`
    },
    {
      id: 'E', title: 'Distance & Bullet Drop',
      shortAction: 'PC: Select 300m → shoot dead-center → see drop in Replay (T) → aim higher & adjust.',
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
        addQuickBtn(c, `${s.scopeMag}x`, () => { s.scopeMag = s.scopeMag === 8 ? 4 : 8; ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); });
        addQuickBtn(c, s.showInset ? 'Inset: On' : 'Inset: Off', () => { s.showInset = !s.showInset; ST.ui.updateInsetVisibility(); ST.ui.renderQuickControls(); }, s.showInset);
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Verified Principle</span><span class="ep-tag ep-creator">Zendex &amp; Bushka</span><span class="ep-tag ep-sim">Illustrative Ballistics</span></div>
          <h3>Bullet Travel Time &amp; Gravity Drop</h3>
          <p>Gravity pulls projectiles downward while they travel downrange. At <strong>80 m</strong> drop is tiny, whereas at <strong>300 m</strong> aiming straight at the head drops below the target.</p>
          <ul>
            <li><strong>Step 1:</strong> Set distance to <strong>300 m</strong>, aim dead-center, fire, and press <strong>T</strong> (or click <strong>Replay</strong>) to watch the arc in the <strong>Drop Inset</strong>.</li>
            <li><strong>Step 2:</strong> Raise your reticle above the target using the dots below center as rough visual references, then fire again.</li>
            <li><strong>Important Phone Caution:</strong> Scope markings are visual references, <em>not</em> universal distance guarantees—switching between <strong>4x</strong> and <strong>8x</strong> (scroll wheel or button), changing sniper rifle velocity, or shooting downhill (Bushka) changes how high you aim!</li>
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
   lessons/stages-f-j.js — lesson stages F..J
   PC simulator inputs are clearly separated from the PUBG Mobile
   phone gameplay concepts being taught.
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
      shortAction: 'PC: Press P (or ▶ Start) → lead ahead of where runner WILL be at impact → press T for Replay.',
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
          <div class="tag-row"><span class="ep-tag ep-creator">Bushka &amp; Zendex</span><span class="ep-tag ep-sim">Simplified Lead Model</span></div>
          <h3>Leading Moving Targets</h3>
          <p><strong>Leading</strong> means aiming where a moving enemy <em>will be</em> when your round arrives—not where they stood when you fired.</p>
          <ul>
            <li><strong>Sideways runs &amp; Patrols:</strong> Consistent sideways speed lets you measure a clean lead ahead of their chest/head.</li>
            <li><strong>Toward / Away:</strong> Almost zero sideways motion across your sightline—minimal horizontal lead needed!</li>
            <li><strong>Random Zig-Zag:</strong> Rapid unpredictable turns punish early shots; on your phone, wait for a straight line or pause (Zendex).</li>
          </ul>
          <div class="math-box" data-math="lead"></div>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Practice Tips on PC</h3>
          <p>Press <strong>P</strong> to start/pause runners. After firing, press <strong>T</strong> (or click <strong>Replay</strong>) to compare the dashed <em>At Fire</em> position against the green <em>At Impact</em> position in the Lead Inset.</p>
        </div>`
    },
    {
      id: 'G', title: 'Cover, Peeking & Exposure',
      shortAction: 'PC: Pre-aim in TPP behind cover → Q/E Peek or stand (C) → Fire fast → duck back before timer fills!',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0.015, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: true, peek: true, weaponSwitch: false, heal: false, reload: true, opponentFire: true, insetAllowed: true };
        s.targets = [makeTarget({ id: 'eCov', x: 0.4, z: 140, mode: 'stationary', helmet: 2, vest: 2, label: 'Enemy Sniper (140m)' })];
        Object.assign(s.opponent, { exposureTimer: 0, lastPeekBucket: null, repeatCount: 0, alertText: 'COVERED' });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.viewMode === 'TPP' ? 'View: TPP' : 'View: FPP', () => { s.viewMode = s.viewMode === 'TPP' ? 'FPP' : 'TPP'; ST.ui.renderQuickControls(); });
        addQuickBtn(c, 'Reset Exposure', () => { s.player.hp = 100; s.opponent.exposureTimer = 0; s.opponent.repeatCount = 0; ST.ui.updateHudStatus(); });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">The Bushka</span><span class="ep-tag ep-verified">Phone TPP Peeking</span></div>
          <h3>📱 On Your Phone: Prepare → Peek → Settle → Fire → Return</h3>
          <ul>
            <li><strong>Pre-align behind cover:</strong> In TPP on your phone, line up your crosshair while safe behind cover, then tap Peek/Stand, settle aim, shoot, and immediately duck back.</li>
            <li><strong>Don't repeat the exact same angle:</strong> Re-peeking the same cover edge lets enemy snipers pre-aim you—move between the brick wall, center wall, and right rock.</li>
            <li><strong>TPP Camera vs. Rifle Barrel:</strong> Your TPP shoulder camera can see around cover even when your muzzle is still blocked (watch for <strong>⊗ BARREL BLOCKED BY COVER</strong>).</li>
          </ul>
          <p class="ep-tag ep-sim">Simulated Enemy Reaction Model: educational timing only, not exact PUBG bot/player timing.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Simulator Keys (PC)</h3>
          <p>Use <strong>W/A/S/D</strong> to shift cover, <strong>C</strong> to crouch/stand, <strong>Q / E</strong> to peek left/right, <strong>Right-Click (F)</strong> to scope, and <strong>Left-Click (Space)</strong> to fire.</p>
        </div>`
    },
    {
      id: 'H', title: 'Shot Selection & Follow-Up',
      shortAction: 'PC: Land a body hit on the runner → press V (SR→AR) immediately to finish before they escape!',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 4; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'top';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: false, reload: true, opponentFire: false, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'tRun', x: -5, z: 95, mode: 'sideways', speed: 3.8, rangeX: 7, helmet: 2, vest: 2, squadMate: true, label: 'Lv.2 Armored Runner (95m)' }),
          makeTarget({ id: 'tL3',  x: 9,  z: 120, mode: 'stationary', helmet: 3, vest: 2, label: 'Lv.3 Sniper (120m)' })
        ];
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause (P)' : '▶ Run (P)', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        addQuickBtn(c, 'Respawn', () => { ST.app.loadStage(7); });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Bushka &amp; Zendex</span><span class="ep-tag ep-sim">Illustrative Armor &amp; HP</span></div>
          <h3>📱 On Your Phone: Shot Selection, AR Follow-Up &amp; Knocks</h3>
          <ul>
            <li><strong>Headshot vs. Body Shot:</strong> Take headshots on stationary enemies; take reliable body shots on fast runners.</li>
            <li><strong>Why body hits don't instant-kill:</strong> Armor absorbs damage (illustrative Lv.2 Vest hit = <strong>55 dmg</strong>). Against a full-HP Lv.3 Helmet, even a bolt headshot leaves them alive (~18 HP here).</li>
            <li><strong>Weapon-Switch Follow-Up:</strong> Tap your <strong>AR button</strong> right after landing a body hit instead of waiting for the slow bolt cycle ("first round starts at zero" — Bushka).</li>
            <li><strong>Squad Knock ≠ Kill:</strong> A knocked player crawls toward cover for a revive; without a safe push or finish, distant knocks are wasted pressure.</li>
          </ul>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Simulator Keys (PC)</h3>
          <p>Press <strong>V</strong> (or <strong>1 / 2</strong>) to swap between Bolt Rifle and Auto AR, hold <strong>Left-Click</strong> to spray the AR (pull mouse down gently to control recoil!), and press <strong>R</strong> to reload.</p>
        </div>`
    },
    {
      id: 'I', title: 'Positioning & Awareness',
      shortAction: 'PC: Press H to Heal behind cover → spot skyline vs hill-blend targets → toggle Suppressor & relocate (WASD)!',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0.03, pitch: 0.012, crouched: false, lean: 0, hp: 62 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.suppressor = false; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'top';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: true, reload: true, opponentFire: true, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'tSky',  x: -11, z: 165, yBase: 6.2, mode: 'stationary', helmet: 2, vest: 2, skyline: true, label: 'Skyline Target (165m)' }),
          makeTarget({ id: 'tCamo', x: 8.5, z: 135, yBase: 0,   mode: 'patrol', speed: 2.2, rangeX: 3.5, helmet: 2, vest: 2, camo: true, label: 'Hill-Blend Target (135m)' })
        ];
        Object.assign(s.opponent, { exposureTimer: 0, repeatCount: 0 });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.suppressor ? 'Suppressor: ON' : 'Suppressor: OFF', () => {
          s.suppressor = !s.suppressor;
          ST.ui.showFeedback('warn', s.suppressor ? 'Suppressor On' : 'Suppressor Off',
            s.suppressor
              ? 'Muzzle flash disappears, making you harder to spot—but bullet tracers & hit indicators still reveal your general angle, so relocate!'
              : 'Bright muzzle flash helps distant snipers spot your exact cover edge.');
          ST.ui.renderQuickControls();
        }, s.suppressor);
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">The Bushka</span><span class="ep-tag ep-beginner">Phone Awareness</span></div>
          <h3>📱 Field Craft &amp; Smart Decisions</h3>
          <ul>
            <li><strong>Avoid skylines:</strong> Notice how the skyline target on the ridge stands out starkly against bright sky, while the hill-blend target blends into terrain until it moves.</li>
            <li><strong>Suppressors don't make you invisible:</strong> Hiding muzzle flash helps, yet you still must relocate after firing.</li>
            <li><strong>Heal before challenging:</strong> You start hurt (<strong>62 HP</strong>). Use Heal behind cover before peeking!</li>
            <li><strong>Smart duel judgment:</strong> Avoid ego-peeking bad angles and only push a knock when cover and angles support it.</li>
          </ul>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Simulator Keys (PC)</h3>
          <p>Press <strong>H</strong> to heal behind cover, <strong>W/A/S/D</strong> to change cover after firing, and toggle <strong>Suppressor</strong> below to see/hear the flash &amp; audio difference.</p>
        </div>`
    },
    {
      id: 'J', title: 'Combined Practical Challenge',
      shortAction: 'PC: Clear all 4 threats combining pre-aim, drop, lead, cover peeks (Q/E/C), Heal (H), Reload (R) & AR (V).',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: true, reload: true, opponentFire: true, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'c1', x: -10,  z: 120, mode: 'stationary', helmet: 2, vest: 2, label: 'Cover Sniper (120m)' }),
          makeTarget({ id: 'c2', x: 3,    z: 210, mode: 'sideways', speed: 5.2, rangeX: 9, helmet: 2, vest: 2, label: 'Sprint Runner (210m)' }),
          makeTarget({ id: 'c3', x: -1.5, z: 280, mode: 'stationary', helmet: 2, vest: 2, label: 'Long Target (280m)' }),
          makeTarget({ id: 'c4', x: 11,   z: 95,  mode: 'patrol', speed: 3.4, rangeX: 4, helmet: 2, vest: 2, label: 'Flanker (95m)' })
        ];
        s.challengeStats = { shots: 0, hits: 0, headshots: 0, preScopeOffsets: [], exposures: [], coverBlockedShots: 0 };
        Object.assign(s.opponent, { exposureTimer: 0, repeatCount: 0 });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause (P)' : '▶ Resume (P)', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        addQuickBtn(c, `${s.scopeMag}x`, () => { s.scopeMag = s.scopeMag === 8 ? 4 : 8; ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); });
        addQuickBtn(c, s.showOverlays ? 'Overlays: ON' : 'Overlays: OFF', () => { s.showOverlays = !s.showOverlays; ST.ui.renderQuickControls(); }, s.showOverlays);
        addQuickBtn(c, 'Feedback Summary', () => ST.ui.showChallengeDiagnostic());
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-beginner">Synthesis Drill</span></div>
          <h3>Combined Range Challenge</h3>
          <p>Eliminate all 4 threats using any firing mode you prefer. Toggle <strong>Overlays: OFF</strong> for realistic unassisted practice, and click <strong>Feedback Summary</strong> anytime for habit diagnostics (pre-scope aim, exposure duration, drop/lead habits, cover clearance).</p>
          <p>Then open <strong>Phone Layout</strong> or <strong>PUBG Phone Settings</strong> to configure your phone layout for real PUBG Mobile matches!</p>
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
   lessons/index.js — combines stage parts into the lesson list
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
   PC key strip, procedural Web Audio SFX, persistence
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp } = ST.math;
  const state = ST.state, el = ST.el;

  /* ---------- Procedural Web Audio SFX (zero external assets) ---------- */
  let actx = null, noiseBuf = null;
  function ensureAudio() {
    if (state.muted || typeof window === 'undefined') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      if (!actx) {
        actx = new AC();
        const len = actx.sampleRate * 0.35;
        noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (actx.state === 'suspended') actx.resume().catch(() => {});
      return actx;
    } catch { return null; }
  }

  function playTone(freq, endFreq, dur, type = 'sine', gainVal = 0.08, delay = 0) {
    const c = ensureAudio(); if (!c) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(g); g.connect(c.destination);
    osc.start(t); osc.stop(t + dur + 0.01);
  }

  function playNoise(dur, filterFreq, gainVal) {
    const c = ensureAudio(); if (!c || !noiseBuf) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(filterFreq, t);
    const g = c.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt); filt.connect(g); g.connect(c.destination);
    src.start(t); src.stop(t + dur + 0.01);
  }

  ST.audio = {
    unlock: ensureAudio,
    playShot(isSR, suppressed) {
      if (suppressed) {
        playNoise(isSR ? 0.14 : 0.07, isSR ? 1400 : 1800, isSR ? 0.18 : 0.11);
        playTone(isSR ? 190 : 240, 75, 0.09, 'triangle', 0.10);
      } else {
        playNoise(isSR ? 0.24 : 0.10, isSR ? 950 : 1550, isSR ? 0.34 : 0.20);
        playTone(isSR ? 150 : 210, 42, isSR ? 0.16 : 0.08, 'sawtooth', isSR ? 0.18 : 0.10);
      }
    },
    playBolt() {
      playTone(900, 520, 0.05, 'triangle', 0.07, 0);
      playTone(620, 1100, 0.06, 'triangle', 0.07, 0.16);
    },
    playReloadStart() { playTone(460, 280, 0.07, 'square', 0.05); },
    playReloadDone() {
      playTone(540, 880, 0.05, 'triangle', 0.08, 0);
      playTone(920, 1180, 0.06, 'triangle', 0.08, 0.07);
    },
    playSwap() { playTone(380, 540, 0.05, 'sine', 0.06); },
    playDryFire() { playTone(1200, 700, 0.03, 'square', 0.05); },
    playHit(zone) {
      if (zone === 'HEAD') {
        playTone(1480, 1850, 0.09, 'sine', 0.13, 0);
        playTone(2200, 1950, 0.08, 'triangle', 0.08, 0.02);
      } else {
        playTone(720, 380, 0.07, 'triangle', 0.09);
      }
    }
  };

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

  function applyHudLayout() {
    const rect = el.playSurface.getBoundingClientRect();
    const W = Math.max(300, rect.width), H = Math.max(200, rect.height);
    Object.entries(ST.CTRL_ELS).forEach(([id, node]) => {
      const cfg = state.layout[id];
      if (!cfg || !node) return;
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
        if (id === 'btnReload' && !state.features.reload) enabled = false;
        if ((id === 'btnPeekLeft' || id === 'btnPeekRight') && !state.features.peek) enabled = false;
        if (id === 'btnWeapon' && !state.features.weaponSwitch) enabled = false;
        if (id === 'btnHeal' && !state.features.heal) enabled = false;
      }
      node.classList.toggle('hidden-ctrl', !(cfg.visible && enabled));
      node.classList.toggle('editing-selected', state.hudEditing && state.selectedCtrlId === id);
    });

    el.hudLayer.classList.toggle('phone-hud-dim', !state.hudEditing && state.phoneHudMode === 'dim');
    el.hudLayer.classList.toggle('phone-hud-off', !state.hudEditing && state.phoneHudMode === 'off');
    document.body.classList.toggle('hud-editing', state.hudEditing);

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
    const curAmmo = state.ammo[w], maxA = state.maxAmmo[w];
    el.txtWeapon.textContent = w === 'SR' ? `Bolt Rifle (${state.scopeMag}x)` : 'Auto AR (4x)';
    el.txtAmmo.textContent = `${curAmmo}/${maxA}`;
    el.txtAmmo.classList.toggle('low', curAmmo > 0 && curAmmo <= (w === 'SR' ? 1 : 6));
    el.txtAmmo.classList.toggle('empty', curAmmo === 0);

    let tag = state.releaseArmed ? 'ARMED' : (w === 'SR' ? state.fireMode.toUpperCase() : 'AUTO');
    let prog = 0, showProg = false, progCol = 'var(--info)';
    if (state.reloadTimer > 0 && state.reloadDuration > 0) {
      tag = `RELOAD ${state.reloadTimer.toFixed(1)}s`;
      prog = 1 - (state.reloadTimer / state.reloadDuration);
      showProg = true; progCol = 'var(--info)';
    } else if (w === 'SR' && state.boltCooldown > 0) {
      tag = 'BOLT';
      prog = 1 - (state.boltCooldown / ST.SIM_PHYSICS.srBoltCycle);
      showProg = true; progCol = 'var(--accent)';
    }
    el.txtModeTag.textContent = tag;
    el.txtModeTag.style.color = state.releaseArmed ? 'var(--good)' : (state.reloadTimer > 0 ? '#85c4ff' : 'var(--accent)');
    el.gunProgressWrap.classList.toggle('hidden-ctrl', !showProg);
    el.gunProgressFill.style.width = `${Math.round(prog * 100)}%`;
    el.gunProgressFill.style.background = progCol;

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
    }
    if (el.pillPcAim && el.txtPcAim) {
      el.pillPcAim.classList.toggle('locked', state.pointerLocked);
      if (state.pointerLocked) {
        el.txtPcAim.textContent = '🖥️ Mouse Locked · LMB Fire · RMB Scope · Esc Cursor';
      } else if (state.pcAimMode === 'lock') {
        el.txtPcAim.textContent = '🖥️ Click range for Mouse Aim (Esc frees cursor)';
      } else {
        el.txtPcAim.textContent = '🖥️ Drag range to Aim · Click Phone HUD or use Keys';
      }
    }
    if (el.pcKeyStrip) {
      const f = state.features;
      const items = [
        `<span class="pc-tag">🖥️ PC Sim:</span>`,
        `<span class="kchip"><kbd>WASD</kbd> Move</span>`,
        `<span class="kchip"><kbd>LMB</kbd>/<kbd>Space</kbd> Fire</span>`,
        `<span class="kchip"><kbd>RMB</kbd>/<kbd>F</kbd> Scope</span>`,
        `<span class="kchip"><kbd>R</kbd> Reload</span>`
      ];
      if (f.crouch) items.push(`<span class="kchip"><kbd>C</kbd> Crouch</span>`);
      if (f.peek) items.push(`<span class="kchip"><kbd>Q</kbd>/<kbd>E</kbd> Peek</span>`);
      if (f.weaponSwitch) items.push(`<span class="kchip"><kbd>V</kbd> Swap</span>`);
      if (f.heal) items.push(`<span class="kchip"><kbd>H</kbd> Heal</span>`);
      if (f.insetAllowed) items.push(`<span class="kchip"><kbd>T</kbd> Replay</span>`);
      items.push(`<span class="kchip"><kbd>G</kbd> Guide</span>`);
      el.pcKeyStrip.innerHTML = items.join('');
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
      if (ev.detail > 0) b.blur(); // keep Space free for firing
      onClick();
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
   ui/feedback.js — shot diagnosis, pedagogical messages, replay UI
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
      else msg = `✓ ${outcome.zone} HIT (-${outcome.damage} HP, ${t.hp} HP left). Swap SR→AR for a fast follow-up!`;

      if (state.stageIndex === 1 && proj.preScopeErr !== null && proj.preScopeErr !== undefined) {
        msg += ` Pre-scope offset was ${proj.preScopeErr.toFixed(1)}°.`;
      }
      showFeedback(t.eliminated || t.knocked ? 'good' : 'warn', outcome.zone === 'HEAD' ? 'Headshot Hit' : 'Target Hit', msg, true);
      return;
    }

    // Causal miss diagnosis strictly from simulation state
    const reasons = [];
    if (!proj.wasScoped && proj.isSR) reasons.push('Fired unscoped (hipfire adds scatter—open Scope/ADS for sniper accuracy)');
    if (proj.wasMoving && proj.isSR) reasons.push('Walking while firing caused slight scope sway');

    if (targetAtClosest && closestPt) {
      const basis = ST.sim.getCameraBasis();
      // Camera-relative lateral offset: +sideDist is screen-right, -sideDist is screen-left
      const sideDist = (closestPt.x - targetAtClosest.x) * basis.right.x + (closestPt.z - targetAtClosest.z) * basis.right.z;
      const targetCenterY = targetAtClosest.y + 1.15;
      const dy = closestPt.y - targetCenterY;
      const targetMovedX = trk[0] ? (targetAtClosest.x - trk[0].x) : 0;

      if (Math.abs(targetMovedX) > 0.35 && Math.abs(closestPt.x - trk[0].x) < 0.65) {
        reasons.push(`Target moved ${Math.abs(targetMovedX).toFixed(1)}m during the ${proj.age.toFixed(2)}s flight—lead further ahead`);
      } else if (Math.abs(sideDist) > 0.28) {
        reasons.push(`Aim passed ${Math.abs(sideDist).toFixed(1)}m ${sideDist < 0 ? 'left' : 'right'} of target`);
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
   phone settings, math blocks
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
          <p>You are operating this simulator with a <strong>PC mouse &amp; keyboard</strong>, while every lesson teaches <strong>PUBG Mobile phone gameplay</strong>. Physics &amp; armor numbers are illustrative educational models—not PUBG Mobile's exact engine.</p>
        </div>`;
      renderMathBlocks();
    } else {
      el.sheetBody.innerHTML = `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-sim">Phone Practice Model Only</span></div>
          <h3>Applying These Settings on Your Phone</h3>
          <p>This website cannot access your account or modify PUBG Mobile on your phone. Test how each behavior works here on PC, then apply your chosen settings manually inside <strong>PUBG Mobile's Settings</strong> on your phone.</p>
          <table class="role-table">
            <thead><tr><th>Phone Input</th><th>Suggested Role (Starting Layout)</th></tr></thead>
            <tbody>
              <tr><td>Left thumb</td><td>Movement (walk, strafe, step in/out of cover)</td></tr>
              <tr><td>Right thumb</td><td>Camera sweep, aim correction &amp; crouch/scope</td></tr>
              <tr><td>Optional left index</td><td>Separate Fire button (3-finger claw layout)</td></tr>
              <tr><td>Nearby accessible</td><td>Scope, Crouch, Peek Left/Right, Reload, Weapon Switch</td></tr>
            </tbody>
          </table>
          <p class="sheet-note">These are beginner-friendly phone starting points—not mandatory pro layouts.</p>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">1</span>Bolt-Action Rifle Firing Mode (${state.fireMode.toUpperCase()})</h4>
          <p><strong>Tap vs. Release:</strong> Tap shoots immediately; Release holds to open scope and shoots when you lift your thumb/finger.</p>
          <p><strong>Phone advice:</strong> Start on <strong>Tap</strong> for calm, deliberate shots; try <strong>Release</strong> later if practicing quickscoping. Switching weapons cancels Release.</p>
          <div class="seg">
            <button class="mini-btn ${state.fireMode === 'tap' ? 'accent' : ''}" type="button" data-opt="fireMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.fireMode === 'release' ? 'accent' : ''}" type="button" data-opt="fireMode" data-val="release">Release</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">2</span>Scope Mode (${state.scopeMode.toUpperCase()})</h4>
          <p><strong>Tap / Hold / Mixed:</strong> Tap toggles scope on/off; Hold stays scoped only while pressed; Mixed taps to toggle and holds to temporarily scope.</p>
          <p><strong>Phone consequence:</strong> Hold feels fast with 3+ claw fingers, whereas Tap prevents thumb strain on 2-thumb phone layouts.</p>
          <div class="seg">
            <button class="mini-btn ${state.scopeMode === 'tap' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.scopeMode === 'hold' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="hold">Hold</button>
            <button class="mini-btn ${state.scopeMode === 'mixed' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="mixed">Mixed</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">3</span>Peek Controls &amp; Lean Mode (${state.leanMode.toUpperCase()})</h4>
          <p><strong>Peek &amp; Fire</strong> enables left/right lean buttons on your phone. <strong>Tap</strong> stays leaned while lining up shots; <strong>Hold</strong> auto-unleans when released so you return to cover faster.</p>
          <div class="seg">
            <button class="mini-btn ${state.leanMode === 'tap' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.leanMode === 'hold' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="hold">Hold</button>
            <button class="mini-btn ${state.leanMode === 'mixed' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="mixed">Mixed</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">4</span>Peek &amp; Open Scope (${state.peekOpensScope ? 'ENABLED' : 'DISABLED'})</h4>
          <p>Automatically opens your scope whenever you tap Lean on your phone. Convenient for quick 2-thumb peeks, though keeping it disabled lets you lean and check angles in TPP without zooming in.</p>
          <div class="seg">
            <button class="mini-btn ${state.peekOpensScope ? 'accent' : ''}" type="button" data-toggle="peekOpensScope">Toggle: ${state.peekOpensScope ? 'Enabled' : 'Disabled'}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">5</span>Phone Camera Rotation While ADS / Leaning</h4>
          <p>When enabled on a phone touchscreen, sliding your finger on the Scope or Lean button turns the camera. Disabling prevents accidental micro-jerks when pressing Scope or Lean with claw fingers. (You can test this directly by dragging the simulated Phone HUD buttons in Cursor/Drag mode.)</p>
          <div class="seg">
            <button class="mini-btn ${state.camRotWhileAds ? 'accent' : ''}" type="button" data-toggle="camRotWhileAds">ADS Rot: ${state.camRotWhileAds ? 'On' : 'Off'}</button>
            <button class="mini-btn ${state.camRotWhileLean ? 'accent' : ''}" type="button" data-toggle="camRotWhileLean">Lean Rot: ${state.camRotWhileLean ? 'On' : 'Off'}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">6</span>Phone Gyroscope (${state.gyroMode.toUpperCase()})</h4>
          <p><strong>Off / Scope On / Always On:</strong> On a phone, <em>Scope On</em> lets you tilt your phone slightly for micro-adjustments only while scoped. (Unavailable on PC desktop browsers—touch/mouse aiming works 100%.)</p>
          <div class="seg">
            <button class="mini-btn ${state.gyroMode !== 'off' ? 'accent' : ''}" type="button" data-action="cycleGyro">Gyro: ${state.gyroMode.toUpperCase()}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">7</span>Scope Sensitivity (${Math.round(state.scopeSens * 100)}%)</h4>
          <p>Lower values give steady precision at long range; higher values track closer running targets faster. Calibrate on your phone in PUBG Mobile's Training Grounds until one thumb flick lands cleanly without overshooting.</p>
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
          } catch { /* fall through */ }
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
        ST.ui.saveLayoutAndPrefs(); ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); renderSheetContent();
        return;
      }
      const togBtn = e.target.closest('[data-toggle]');
      if (togBtn) {
        state[togBtn.dataset.toggle] = !state[togBtn.dataset.toggle];
        ST.ui.saveLayoutAndPrefs(); renderSheetContent();
        return;
      }
      const actBtn = e.target.closest('[data-action="cycleGyro"]');
      if (actBtn) { ST.input.toggleGyroCycle(); }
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
   ui/input.js — PC mouse-lock + drag-aim + keyboard controls,
   plus multi-touch pointer events & optional phone gyroscope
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
  let pcSpaceHeld = false;
  let pcScopePressTime = 0;
  let ignoreFirstLockMove = false;
  let wheelDebounceAt = 0;

  function isKeyboardMoving() {
    return kbKeys.has('w') || kbKeys.has('a') || kbKeys.has('s') || kbKeys.has('d');
  }
  function getMoveVector() { return isKeyboardMoving() ? kbVec : joyVec; }

  function exitPointerLock() {
    try {
      if (document.pointerLockElement === el.playSurface && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch { /* ignore */ }
  }

  function requestPointerLockSafe() {
    if (state.pcAimMode !== 'lock' || state.hudEditing || state.sheetOpen) return;
    try {
      if (el.playSurface.requestPointerLock) {
        const res = el.playSurface.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch { /* fallback drag still works */ }
  }

  function clearAllPointers() {
    activePointers.clear();
    pcMouseLeftHeld = false;
    pcSpaceHeld = false;
    joyVec.x = 0; joyVec.y = 0;
    kbVec.x = 0; kbVec.y = 0;
    kbKeys.clear();
    el.joyKnob.style.transform = 'translate(0px, 0px)';
    if (state.releaseArmed) {
      state.releaseArmed = false;
      if (state.fireMode === 'release') state.scoped = false;
    }
    ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
  }

  window.addEventListener('blur', () => { clearAllPointers(); exitPointerLock(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearAllPointers(); });
  window.addEventListener('orientationchange', () => { clearAllPointers(); setTimeout(ST.app.handleResize, 120); });
  el.playSurface.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === el.playSurface;
    state.pointerLocked = locked;
    ignoreFirstLockMove = locked;
    if (!locked) {
      pcMouseLeftHeld = false;
      if (state.releaseArmed && !pcSpaceHeld) releaseFire(false);
    } else {
      activePointers.clear();
    }
    ST.ui.updatePcHints();
  });

  /* ---------- Pointer Lock mouse events (PC FPS Aim) ---------- */
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== el.playSurface) return;
    if (ignoreFirstLockMove) { ignoreFirstLockMove = false; return; }
    if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
    const isAdsDrag = pcMouseLeftHeld || state.releaseArmed;
    rotateAimByPixels(e.movementX, e.movementY, isAdsDrag);
  });

  window.addEventListener('mousedown', (e) => {
    if (document.pointerLockElement !== el.playSurface) return;
    ST.audio.unlock();
    if (e.button === 0) {
      pcMouseLeftHeld = true;
      pressFire(true, null);
    } else if (e.button === 2) {
      if (state.fireMode === 'release' && state.releaseArmed) {
        cancelReleaseShot(false);
      } else {
        pcScopePressTime = performance.now();
        toggleScope(state.scopeMode === 'tap' ? !state.scoped : true);
      }
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (document.pointerLockElement !== el.playSurface) return;
    if (e.button === 0) {
      pcMouseLeftHeld = false;
      if (state.releaseArmed && !pcSpaceHeld) releaseFire(false);
    } else if (e.button === 2) {
      const held = performance.now() - pcScopePressTime;
      if (state.scopeMode === 'hold' || (state.scopeMode === 'mixed' && held >= 220)) {
        toggleScope(false);
      }
    }
  });

  el.playSurface.addEventListener('wheel', (e) => {
    if (state.hudEditing) return;
    if (e.target.closest('#sideSheet, #threePanel')) return;
    const now = performance.now();
    if (now - wheelDebounceAt < 180) return;
    if (state.weapon === 'SR' && (state.scoped || state.stageIndex === 4 || state.stageIndex === 9)) {
      e.preventDefault();
      wheelDebounceAt = now;
      state.scopeMag = state.scopeMag === 8 ? 4 : 8;
      ST.ui.updateHudStatus();
      ST.ui.renderQuickControls();
    }
  }, { passive: false });

  /* ---------- Non-locked pointer & touch handling ---------- */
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

    // Open range clicked on PC: enter Mouse Lock if enabled, AND allow drag fallback
    if (e.pointerType === 'mouse' && e.button === 0 && state.pcAimMode === 'lock') {
      requestPointerLockSafe();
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
        if (state.ammo.SR > 0) { state.reloadTimer = 0; state.reloadDuration = 0; }
        else { ST.audio.playDryFire(); return; }
      }
      if (state.ammo.SR <= 0) { ST.audio.playDryFire(); ST.sim.startReload(true); return; }
      if (state.boltCooldown > 0) {
        ST.ui.showFeedback('warn', 'Cycling Bolt', 'Wait for bolt cycle before arming the next shot.');
        return;
      }
      state.releaseArmed = true;
      state.scoped = true;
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
    const sens = state.scopeLerp > 0.25 ? (isAdsDrag ? state.adsSens : state.scopeSens) : state.cameraSens;
    const radPerPx = 0.0040 * fovFactor * (0.20 + sens * 1.20);
    state.player.yaw = clamp(state.player.yaw - dx * radPerPx, -1.15, 1.15);
    state.player.pitch = clamp(state.player.pitch - dy * radPerPx, -0.42, 0.45);
  }

  function toggleScope(want) {
    if (want && (state.reloadTimer > 0 || state.swapTimer > 0)) return;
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
      : 'Shot cancelled. (Right-Click / X / Cancel button is a PC/simulator convenience; on your phone, players switch weapons or hit the opposite trigger.)');
  }

  /* ---------- Keyboard controls (PC) ---------- */
  const KEY_AIM_SPEED = 480;
  function keyboardTick(dt) {
    if (kbKeys.has('ArrowLeft')) rotateAimByPixels(-KEY_AIM_SPEED * dt, 0, false);
    if (kbKeys.has('ArrowRight')) rotateAimByPixels(KEY_AIM_SPEED * dt, 0, false);
    if (kbKeys.has('ArrowUp')) rotateAimByPixels(0, -KEY_AIM_SPEED * dt, false);
    if (kbKeys.has('ArrowDown')) rotateAimByPixels(0, KEY_AIM_SPEED * dt, false);
    kbVec.y = (kbKeys.has('w') ? 1 : 0) - (kbKeys.has('s') ? 1 : 0);
    kbVec.x = (kbKeys.has('d') ? 1 : 0) - (kbKeys.has('a') ? 1 : 0);
  }

  function keyName(ev) {
    const k = ev.key;
    if (k === ' ') return ' ';
    if (k.length === 1) return k.toLowerCase();
    return k;
  }

  window.addEventListener('keydown', (ev) => {
    const k = keyName(ev);
    if (ev.target.closest && ev.target.closest('input, textarea, select')) return;
    ST.audio.unlock();

    const continuous = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'];
    if (ev.repeat && !continuous.includes(k)) return;

    switch (k) {
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
      case 'w': case 'a': case 's': case 'd':
        kbKeys.add(k); ev.preventDefault(); break;
      case ' ':
        ev.preventDefault();
        if (state.hudEditing) break;
        pcSpaceHeld = true;
        pressFire(true, null);
        break;
      case 'f':
        if (!state.hudEditing) toggleScope(!state.scoped);
        break;
      case 'r':
        if (!state.hudEditing) ST.sim.startReload(false);
        break;
      case 'c':
        if (state.features.crouch && !state.hudEditing) {
          state.player.crouched = !state.player.crouched;
          ST.ui.updateHudStatus();
        }
        break;
      case 'q':
        if (state.features.peek && !state.hudEditing) setLean(state.player.lean === -1 ? 0 : -1);
        break;
      case 'e':
        if (state.features.peek && !state.hudEditing) setLean(state.player.lean === 1 ? 0 : 1);
        break;
      case 'v': case '1': case '2':
        if (state.features.weaponSwitch && !state.hudEditing) ST.sim.switchWeapon();
        break;
      case 'x':
        if (state.releaseArmed) cancelReleaseShot(false);
        break;
      case 'h':
        if (state.features.heal && !state.hudEditing) ST.sim.healPlayer();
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
        if (!state.hudEditing) {
          state.targetRunning = !state.targetRunning;
          ST.ui.renderQuickControls();
        }
        break;
      case 'g':
        ST.nav.toggleSheet();
        break;
      case 'm':
        state.pcAimMode = state.pcAimMode === 'lock' ? 'drag' : 'lock';
        if (state.pcAimMode === 'drag') exitPointerLock();
        else requestPointerLockSafe();
        ST.ui.saveLayoutAndPrefs();
        ST.ui.updatePcHints();
        break;
      case '[':
        if (state.stageIndex > 0) ST.app.loadStage(state.stageIndex - 1);
        break;
      case ']':
        if (state.stageIndex < ST.LESSONS.length - 1) ST.app.loadStage(state.stageIndex + 1);
        break;
      case 'Escape':
        if (state.hudEditing) { ST.nav.toggleHudEditor(false); }
        else if (state.sheetOpen) { ST.nav.closeSheet(); }
        else { ST.ui.hideFeedback(); state.replayActive = false; ST.ui.syncReplayButton(false); }
        break;
    }
  });

  window.addEventListener('keyup', (ev) => {
    const k = keyName(ev);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) {
      kbKeys.delete(k);
      if (!isKeyboardMoving()) {
        kbVec.x = 0; kbVec.y = 0;
        el.joyKnob.style.transform = 'translate(0px, 0px)';
      }
    }
    if (k === ' ') {
      pcSpaceHeld = false;
      if (state.releaseArmed && !pcMouseLeftHeld) releaseFire(false);
    }
  });

  function autoFireTick() {
    if (state.weapon !== 'AR' || state.arCooldown > 0 || state.swapTimer > 0) return;
    if (pcMouseLeftHeld || pcSpaceHeld) { ST.sim.attemptFireShot(); return; }
    for (const ptr of activePointers.values()) {
      if (ptr.role === 'arFire') { ST.sim.attemptFireShot(); return; }
    }
  }

  /* ---------- Optional phone gyroscope aiming ---------- */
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
      ST.ui.showFeedback('warn', 'Gyroscope Unavailable', 'No motion sensor API detected (normal on PC desktop browsers). Mouse & touch aiming remain active.');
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
      ST.ui.showFeedback('warn', 'Sensor Blocked', 'Browser blocked motion sensors. Mouse & touch aiming remain active.');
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
          ST.ui.showFeedback('warn', 'No Sensor Data', 'No gyroscope events arrived (expected on PC desktop).');
        }
      }, 900);
    }
    return true;
  }

  ST.input = {
    getMoveVector, isKeyboardMoving, clearAllPointers, exitPointerLock,
    pressFire, releaseFire, toggleScope, setLean, cancelReleaseShot,
    rotateAimByPixels, keyboardTick, autoFireTick, toggleGyroCycle
  };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/ui/nav.js`
```javascript
/* ============================================================
   ui/nav.js — top bar navigation, sheet toggles, editor bindings,
   PC aim/HUD toggles, stage stepper dots
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function blurOnMouse(btn, fn) {
    btn.addEventListener('click', (ev) => {
      if (ev.detail > 0) btn.blur();
      fn(ev);
    });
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
      blurOnMouse(b, () => ST.app.loadStage(idx));
      el.stageStepper.appendChild(b);
    });
  }

  function openSheet() {
    ST.input.exitPointerLock();
    state.sheetOpen = true;
    el.sideSheet.classList.add('open');
    el.btnSheet.classList.add('active');
    ST.ui.hideFeedback();
    ST.ui.renderSheetContent();
    setTimeout(ST.app.handleResize, 20);
  }
  function closeSheet() {
    state.sheetOpen = false;
    el.sideSheet.classList.remove('open');
    el.btnSheet.classList.remove('active');
    setTimeout(ST.app.handleResize, 20);
  }
  function toggleSheet() { state.sheetOpen ? closeSheet() : openSheet(); }

  function toggleHudEditor(force) {
    const want = force === undefined ? !state.hudEditing : !!force;
    if (want) ST.input.exitPointerLock();
    state.hudEditing = want;
    el.editorToolbar.classList.toggle('visible', state.hudEditing);
    el.btnHudEdit.classList.toggle('active', state.hudEditing);
    if (state.hudEditing) ST.ui.selectEditorControl(state.selectedCtrlId || 'btnFireRight');
    ST.ui.applyHudLayout();
  }

  function initNavBindings() {
    blurOnMouse(el.btnPrev, () => ST.app.loadStage(state.stageIndex - 1));
    blurOnMouse(el.btnNext, () => ST.app.loadStage(state.stageIndex + 1));
    blurOnMouse(el.btnRetry, () => ST.app.loadStage(state.stageIndex));
    blurOnMouse(el.btnReset, () => {
      state.challengeStats = { shots: 0, hits: 0, headshots: 0, preScopeOffsets: [], exposures: [], coverBlockedShots: 0 };
      ST.app.loadStage(0);
      ST.ui.showFeedback('good', 'Lessons Reset', 'Returned to Stage 1 while preserving your custom Phone HUD layout.');
    });

    if (el.btnAimMode) {
      blurOnMouse(el.btnAimMode, () => {
        state.pcAimMode = state.pcAimMode === 'lock' ? 'drag' : 'lock';
        if (state.pcAimMode === 'drag') ST.input.exitPointerLock();
        ST.ui.saveLayoutAndPrefs();
        ST.ui.updatePcHints();
      });
    }
    if (el.btnPhoneHud) {
      blurOnMouse(el.btnPhoneHud, () => {
        const order = ['on', 'dim', 'off'];
        state.phoneHudMode = order[(order.indexOf(state.phoneHudMode) + 1) % order.length];
        ST.ui.saveLayoutAndPrefs();
        ST.ui.applyHudLayout();
        ST.ui.updatePcHints();
      });
    }
    if (el.btnMute) {
      blurOnMouse(el.btnMute, () => {
        state.muted = !state.muted;
        ST.ui.saveLayoutAndPrefs();
        ST.ui.updatePcHints();
      });
    }

    blurOnMouse(el.btnSheet, toggleSheet);
    blurOnMouse(el.btnCloseSheet, closeSheet);
    blurOnMouse(el.sheetTabLesson, () => {
      state.sheetTab = 'lesson';
      el.sheetTabLesson.classList.add('active'); el.sheetTabSettings.classList.remove('active');
      ST.ui.renderSheetContent();
    });
    blurOnMouse(el.sheetTabSettings, () => {
      state.sheetTab = 'settings';
      el.sheetTabSettings.classList.add('active'); el.sheetTabLesson.classList.remove('active');
      ST.ui.renderSheetContent();
    });

    blurOnMouse(el.btnHudEdit, () => toggleHudEditor());
    blurOnMouse(el.edDone, () => {
      toggleHudEditor(false);
      ST.ui.saveLayoutAndPrefs(); ST.ui.applyHudLayout();
      ST.ui.showFeedback('good', 'Phone Layout Saved', 'Saved locally for phone layout practice & testing.');
    });
    blurOnMouse(el.edPreset2, () => {
      state.activePreset = 'twoThumb';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.twoThumb));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl(state.selectedCtrlId);
    });
    blurOnMouse(el.edPreset3, () => {
      state.activePreset = 'threeFinger';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.threeFinger));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireLeft');
    });
    blurOnMouse(el.edRestore, () => {
      state.activePreset = 'twoThumb';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.twoThumb));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireRight');
    });
    blurOnMouse(el.edToggleLeftFire, () => {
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

    blurOnMouse(el.btnReplay, () => {
      if (!state.lastShotReplay) return;
      state.replayActive = !state.replayActive;
      state.replayTime = 0;
      if (state.features.insetAllowed) { state.showInset = true; ST.ui.updateInsetVisibility(); }
      ST.ui.syncReplayButton(true);
    });
    blurOnMouse(el.btnDismissFb, () => {
      ST.ui.hideFeedback();
      state.replayActive = false;
      ST.ui.syncReplayButton(false);
    });
    blurOnMouse(el.tabSide, () => { state.insetMode = 'side'; ST.ui.updateInsetVisibility(); });
    blurOnMouse(el.tabTop, () => { state.insetMode = 'top'; ST.ui.updateInsetVisibility(); });
    blurOnMouse(el.btnCloseInset, () => { state.showInset = false; ST.ui.updateInsetVisibility(); });
    blurOnMouse(el.btnPortraitFallback, () => {
      state.portraitBypassed = true;
      el.portraitGuard.classList.remove('visible');
    });
  }

  ST.nav = { renderStageStepper, openSheet, closeSheet, toggleSheet, toggleHudEditor, initNavBindings };
})(typeof window !== 'undefined' ? window : globalThis);
```

---

### `js/render/scene.js`
```javascript
/* ============================================================
   render/scene.js — main 3D range scene (or 2D fallback) +
   shared trajectory replay overlay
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
    { x: -120, y: 0, z: 240 }, { x: -45, y: 8.5, z: 240 }, { x: -11, y: 6.2, z: 165 },
    { x: 18, y: 17, z: 220 }, { x: 95, y: 22, z: 230 }, { x: 120, y: 0, z: 240 }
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
      ctx.beginPath();
      ctx.moveTo(tp.x, tp.y); ctx.lineTo(b.x, b.y);
      ctx.stroke();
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
        const sP = projectPoint({ x: -19, y: 0.9, z }, basis, focal, W, H);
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
      const passes = [
        { style: 'rgba(255,214,110,0.16)', width: lw * 3.4 },
        { style: 'rgba(255,232,150,0.85)', width: lw }
      ];
      for (const pass of passes) {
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
      // Trajectory replay overlay aligns 1:1 with the 3D WebGL camera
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

      if (state.scopeLerp < 0.55 && state.viewMode === 'TPP') ST.render.drawTppPlayerSilhouette(W, H, muzzleBlocked);
      else if (state.scopeLerp < 0.55 && state.viewMode === 'FPP') ST.render.drawFppWeapon2D(W, H, muzzleBlocked);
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

### `js/render/overlays.js`
```javascript
/* ============================================================
   render/overlays.js — dynamic crosshair, smooth scope glass,
   FPP/TPP silhouettes, reload/bolt progress, hit markers
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { roundRectPath, clamp } = ST.math;
  const ctx = ST.ctx, state = ST.state;

  function drawNormalCrosshair(W, H, blocked, alpha = 1) {
    if (alpha <= 0.02) return;
    const cx = W * 0.5, cy = H * 0.5;
    const moveBloom = state.player.movingSpeed > 0.35 ? 6 : 0;
    const fireBloom = state.recoil.bloom * 12 + state.recoil.visualKick * 5;
    const gap = (9 + moveBloom + fireBloom) * (1 - state.scopeLerp * 0.5);
    ctx.save();
    ctx.globalAlpha = alpha;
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

    // Reload / Bolt / Empty magazine indicator near crosshair
    if (state.reloadTimer > 0 && state.reloadDuration > 0) {
      const p = clamp(1 - state.reloadTimer / state.reloadDuration, 0, 1);
      ctx.strokeStyle = 'rgba(77,166,255,0.95)'; ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.stroke();
    } else if (state.ammo[state.weapon] === 0) {
      ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#ff8a87';
      ctx.fillText('PRESS R TO RELOAD', cx, cy + 26);
    }

    if (blocked) {
      const msg = '⊗ BARREL BLOCKED BY COVER';
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      const w = ctx.measureText(msg).width;
      roundRectPath(ctx, cx - w / 2 - 8, cy + 20, w + 16, 17, 6);
      ctx.fillStyle = 'rgba(46,14,14,0.72)'; ctx.fill();
      ctx.strokeStyle = 'rgba(239,83,80,0.5)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#ff8a87';
      ctx.fillText(msg, cx, cy + 32);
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
    ctx.globalAlpha = alpha;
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
    const mag = `${state.scopeMag}x`;
    const mw = ctx.measureText(mag).width;
    roundRectPath(ctx, cx + R * 0.38, cy + R * 0.46, mw + 14, 16, 5);
    ctx.fillStyle = 'rgba(10,14,19,0.55)'; ctx.fill();
    ctx.fillStyle = 'rgba(232,165,59,0.95)';
    ctx.fillText(mag, cx + R * 0.38 + (mw + 14) / 2, cy + R * 0.46 + 11.5);

    if (state.weapon === 'SR' && state.boltCooldown > 0 && state.followThroughTimer <= 0) {
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = 'rgba(245,197,102,0.88)';
      ctx.fillText('CYCLING BOLT...', cx, cy + R * 0.62);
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
    const rel = state.reloadTimer > 0 && state.reloadDuration > 0
      ? Math.sin((1 - state.reloadTimer / state.reloadDuration) * Math.PI) : 0;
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
    ctx.lineTo(bX + 26, shoY + 26 + rel * 18);
    ctx.stroke();

    ctx.strokeStyle = blocked ? '#ef5350' : '#3a4450';
    ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bX + 20 - kick * 8, shoY + 16 + rel * 24);
    ctx.lineTo(W * 0.5, H * 0.5 + 28 - kick * 12 + rel * 32);
    ctx.stroke();
    ctx.restore();
  }

  function drawFppWeapon2D(W, H, blocked) {
    const kick = state.recoil.visualKick;
    const rel = state.reloadTimer > 0 && state.reloadDuration > 0
      ? Math.sin((1 - state.reloadTimer / state.reloadDuration) * Math.PI) : 0;
    const sx = W * (0.72 - state.scopeLerp * 0.22) + kick * 14;
    const sy = H * 0.90 + kick * 20 + rel * 48;
    ctx.save();
    ctx.strokeStyle = blocked ? '#ef5350' : '#2f3944';
    ctx.lineWidth = state.weapon === 'SR' ? 14 : 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(W * 0.54 + kick * 4, H * 0.62 - kick * 12 + rel * 26);
    ctx.stroke();
    ctx.strokeStyle = '#1b222a';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(sx - 28, sy - 38);
    ctx.lineTo(W * 0.54 + kick * 4, H * 0.62 - kick * 12 + rel * 26);
    ctx.stroke();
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
          const sx = toX(pt.z), sy = clamp