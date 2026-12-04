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