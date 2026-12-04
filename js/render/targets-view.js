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
