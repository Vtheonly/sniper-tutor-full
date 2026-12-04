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