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
