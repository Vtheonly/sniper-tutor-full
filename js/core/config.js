/* ============================================================
   core/config.js — namespace bootstrap + simulation constants
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  ST.STORAGE_KEY_LAYOUT = 'pubgm_sniper_tutor_layout_v3';
  ST.STORAGE_KEY_PREFS = 'pubgm_sniper_tutor_prefs_v3';

  // Clearly labelled illustrative educational constants
  // (does not replicate the PUBG Mobile engine).
  ST.SIM_PHYSICS = {
    muzzleSpeedSR: 600,   // m/s illustrative bolt-action muzzle velocity
    gravity: 14,          // m/s^2 illustrative constant gravity (no drag)
    arSpeed: 720,         // m/s illustrative automatic rifle velocity
    srMagSize: 5,
    arMagSize: 30,
    srBoltCycle: 1.05,    // seconds to chamber next round
    srFollowThrough: 0.28,// seconds scope stays crisp to watch bullet trace
    srReloadTime: 2.05,   // seconds magazine reload
    arFireRate: 0.115,    // seconds between automatic shots
    arReloadTime: 1.70,   // seconds AR reload
    swapTime: 0.22,       // seconds weapon equip transition
    srAdsSpeed: 8.2,      // ADS transition rate
    arAdsSpeed: 9.6,
    eyeStand: 1.65,
    eyeCrouch: 1.02,
    leanOffsetX: 0.42,
    leanOffsetY: -0.08,
    tppCamRight: 0.44,
    tppCamBack: 1.50,
    tppCamUp: 0.16,
    targetStandH: 1.75,
    headCenterY: 1.57,
    headRadius: 0.17,
    torsoHalfW: 0.25,
    torsoMinY: 0.78,
    torsoMaxY: 1.40,
    legHalfW: 0.22
  };

  ST.COVER_BOXES = [
    { id: 'wallLow',   name: 'Low Concrete Wall', minX: -1.10, maxX: 1.10,  minY: 0, maxY: 1.18, minZ: 2.00, maxZ: 2.38, color: '#697482' },
    { id: 'wallTall',  name: 'Tall Brick Pillar', minX: -2.65, maxX: -1.15, minY: 0, maxY: 2.15, minZ: 2.00, maxZ: 2.48, color: '#7a574b' },
    { id: 'rockRight', name: 'Right Range Rock',  minX: 1.40,  maxX: 3.15,  minY: 0, maxY: 1.72, minZ: 1.90, maxZ: 2.55, color: '#63615b' }
  ];

  ST.SCOPE_FOV = {
    1: (54 * Math.PI) / 180,
    4: (5.04 * Math.PI) / 180,
    8: (2.52 * Math.PI) / 180
  };

  ST.PRESET_LAYOUTS = {
    twoThumb: {
      joyMove:      { xPct: 11, yPct: 76, size: 96, opacity: 0.85, visible: true },
      btnFireLeft:  { xPct: 9,  yPct: 28, size: 58, opacity: 0.88, visible: false },
      btnFireRight: { xPct: 89, yPct: 73, size: 62, opacity: 0.92, visible: true },
      btnScope:     { xPct: 89, yPct: 47, size: 52, opacity: 0.92, visible: true },
      btnCrouch:    { xPct: 77, yPct: 76, size: 46, opacity: 0.88, visible: true },
      btnReload:    { xPct: 68, yPct: 57, size: 46, opacity: 0.88, visible: true },
      btnPeekLeft:  { xPct: 9,  yPct: 48, size: 46, opacity: 0.88, visible: true },
      btnPeekRight: { xPct: 18, yPct: 48, size: 46, opacity: 0.88, visible: true },
      btnWeapon:    { xPct: 77, yPct: 57, size: 46, opacity: 0.88, visible: true },
      btnHeal:      { xPct: 77, yPct: 36, size: 46, opacity: 0.88, visible: true }
    },
    threeFinger: {
      joyMove:      { xPct: 11, yPct: 76, size: 96, opacity: 0.85, visible: true },
      btnFireLeft:  { xPct: 9,  yPct: 27, size: 62, opacity: 0.92, visible: true },
      btnFireRight: { xPct: 90, yPct: 79, size: 52, opacity: 0.72, visible: true },
      btnScope:     { xPct: 88, yPct: 55, size: 56, opacity: 0.92, visible: true },
      btnCrouch:    { xPct: 77, yPct: 78, size: 46, opacity: 0.88, visible: true },
      btnReload:    { xPct: 68, yPct: 57, size: 46, opacity: 0.88, visible: true },
      btnPeekLeft:  { xPct: 9,  yPct: 48, size: 46, opacity: 0.88, visible: true },
      btnPeekRight: { xPct: 18, yPct: 48, size: 46, opacity: 0.88, visible: true },
      btnWeapon:    { xPct: 77, yPct: 57, size: 46, opacity: 0.88, visible: true },
      btnHeal:      { xPct: 77, yPct: 36, size: 46, opacity: 0.88, visible: true }
    }
  };

  ST.BUTTON_ROLES = {
    joyMove:      'Phone Left thumb — Movement: walks/strafes character without rotating aim. (PC: W/A/S/D)',
    btnFireLeft:  'Phone Optional left index finger — Separate Fire: shoots without disturbing right-thumb aim.',
    btnFireRight: 'Phone Right thumb — Primary Fire (Tap or Hold & Release). (PC: Left-Click / Space)',
    btnScope:     'Phone Accessible thumb — Scope (ADS): zooms in to precision reticle. (PC: Right-Click / F)',
    btnCrouch:    'Phone Nearby thumb — Crouch: ducks behind waist-high concrete wall. (PC: C)',
    btnReload:    'Phone Nearby accessible — Reload: inserts fresh magazine behind cover. (PC: R)',
    btnPeekLeft:  'Phone Nearby control — Peek Left: tilts rifle & head left around cover. (PC: Q)',
    btnPeekRight: 'Phone Nearby control — Peek Right: tilts rifle & head right around cover. (PC: E)',
    btnWeapon:    'Phone Nearby control — Weapon Switch: swaps Bolt Sniper ↔ Automatic AR. (PC: V)',
    btnHeal:      'Phone Nearby control — Heal: restores HP behind cover before peeking. (PC: H)'
  };
})(typeof window !== 'undefined' ? window : globalThis);