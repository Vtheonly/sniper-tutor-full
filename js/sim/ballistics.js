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