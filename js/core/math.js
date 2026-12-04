/* ============================================================
   core/math.js — pure math / geometry helpers (Node-testable)
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { const x = 1 - clamp(t, 0, 1); return 1 - x * x * x; }
  function easeInOutCubic(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
  function cross3(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
  function normalize3(v) {
    const l = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  }
  function shadeColor(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  function segmentIntersectsAABB(p0, p1, box) {
    const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
    let tmin = 0, tmax = 1;
    for (const [o, d, bmin, bmax] of [
      [p0.x, dx, box.minX, box.maxX],
      [p0.y, dy, box.minY, box.maxY],
      [p0.z, dz, box.minZ, box.maxZ]
    ]) {
      if (Math.abs(d) < 1e-8) {
        if (o < bmin || o > bmax) return null;
      } else {
        let t1 = (bmin - o) / d, t2 = (bmax - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }
    return { t: tmin, point: { x: p0.x + dx * tmin, y: p0.y + dy * tmin, z: p0.z + dz * tmin } };
  }

  function segmentSphereHit(p0, p1, c, r) {
    const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
    const fx = p0.x - c.x, fy = p0.y - c.y, fz = p0.z - c.z;
    const a = dx * dx + dy * dy + dz * dz;
    const b = 2 * (fx * dx + fy * dy + fz * dz);
    const cc = fx * fx + fy * fy + fz * fz - r * r;
    let disc = b * b - 4 * a * cc;
    if (disc < 0 || a < 1e-8) return null;
    disc = Math.sqrt(disc);
    const t1 = (-b - disc) / (2 * a), t2 = (-b + disc) / (2 * a);
    const t = t1 >= 0 && t1 <= 1 ? t1 : (t2 >= 0 && t2 <= 1 ? t2 : -1);
    return t < 0 ? null : { x: p0.x + dx * t, y: p0.y + dy * t, z: p0.z + dz * t };
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function roundRectPath(c2d, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c2d.beginPath();
    c2d.moveTo(x + rr, y);
    c2d.lineTo(x + w - rr, y);
    c2d.arcTo(x + w, y, x + w, y + rr, rr);
    c2d.lineTo(x + w, y + h - rr);
    c2d.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    c2d.lineTo(x + rr, y + h);
    c2d.arcTo(x, y + h, x, y + h - rr, rr);
    c2d.lineTo(x, y + rr);
    c2d.arcTo(x, y, x + rr, y, rr);
    c2d.closePath();
  }

  ST.math = {
    clamp, lerp, easeOutCubic, easeInOutCubic,
    cross3, normalize3, shadeColor,
    segmentIntersectsAABB, segmentSphereHit,
    mulberry32, roundRectPath
  };
})(typeof window !== 'undefined' ? window : globalThis);