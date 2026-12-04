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