/* ============================================================
   core/state.js — central application state
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { safeLoad } = ST.storage;

  const savedPrefs = safeLoad(ST.STORAGE_KEY_PREFS, {});
  const savedLayout = safeLoad(ST.STORAGE_KEY_LAYOUT, null);

  ST.state = {
    stageIndex: 0,
    player: {
      x: 0, z: -1.2, yaw: 0, pitch: 0.01,
      crouched: false, crouchLerp: 0, lean: 0, leanLerp: 0,
      hp: 100, healTimer: 0, swayPhase: 0, movingSpeed: 0
    },
    viewMode: 'TPP', weapon: 'SR', boltCooldown: 0, arCooldown: 0,
    ammo: { SR: ST.SIM_PHYSICS.srMagSize, AR: ST.SIM_PHYSICS.arMagSize },
    maxAmmo: { SR: ST.SIM_PHYSICS.srMagSize, AR: ST.SIM_PHYSICS.arMagSize },
    reloadTimer: 0, reloadDuration: 0, swapTimer: 0,
    followThroughTimer: 0, boltSoundPlayed: false, releaseUnscopeTimer: 0,
    scopeLerp: 0,
    recoil: { pitchOffset: 0, yawOffset: 0, visualKick: 0, bloom: 0 },
    pcAimMode: savedPrefs.pcAimMode === 'drag' ? 'drag' : 'lock',
    pointerLocked: false, phoneHudMode: savedPrefs.phoneHudMode || 'dim',
    muted: !!savedPrefs.muted,
    scoped: false, scopeMag: 8,
    scopeMode: savedPrefs.scopeMode || 'tap',
    fireMode: savedPrefs.fireMode || 'tap',
    leanMode: savedPrefs.leanMode || 'tap',
    peekOpensScope: !!savedPrefs.peekOpensScope,
    camRotWhileAds: savedPrefs.camRotWhileAds ?? true,
    camRotWhileLean: savedPrefs.camRotWhileLean ?? false,
    scopeSens: savedPrefs.scopeSens ?? 0.65,
    cameraSens: savedPrefs.cameraSens ?? 0.85,
    adsSens: savedPrefs.adsSens ?? 0.65,
    gyroMode: 'off', gyroSens: savedPrefs.gyroSens ?? 0.90,
    gyroBaseline: null, gyroLast: null,
    releaseArmed: false, suppressor: false,
    showOverlays: true, showInset: false, insetMode: 'side',
    targetRunning: true,
    sheetOpen: false, sheetTab: 'lesson', modelsOpen: false,
    hudEditing: false, selectedCtrlId: 'btnFireRight',
    activePreset: savedPrefs.activePreset || 'twoThumb',
    portraitBypassed: false,
    features: { crouch: false, peek: false, weaponSwitch: false, heal: false, opponentFire: false, insetAllowed: false },
    targets: [], projectiles: [], particles: [],
    uiFx: [],                 // transient screen effects: hit markers, floating damage numbers
    muzzleFlashTimer: 0, sightBlocked: false,
    opponent: { exposureTimer: 0, warnThreshold: 2.5, lastPeekBucket: null, repeatCount: 0, alertText: 'COVERED' },
    lastShotReplay: null, replayActive: false, replayTime: 0,
    stageMeta: {},
    challengeStats: { shots: 0, hits: 0, headshots: 0, preScopeOffsets: [], exposures: [], coverBlockedShots: 0 },
    layout: JSON.parse(JSON.stringify(Object.assign({}, ST.PRESET_LAYOUTS.twoThumb, savedLayout || {})))
  };
})(typeof window !== 'undefined' ? window : globalThis);
