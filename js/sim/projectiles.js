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