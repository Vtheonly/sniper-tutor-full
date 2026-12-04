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
