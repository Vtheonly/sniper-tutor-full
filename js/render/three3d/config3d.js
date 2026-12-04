/* ============================================================
   render/three3d/config3d.js — registry of REAL 3D models
   downloaded from the internet + grip calibration defaults.

   The models are real GLB assets fetched at runtime:
     - local-first  (assets/models/*.glb, works when served over HTTP)
     - CDN fallback (jsDelivr, CORS-enabled, works even from file://)

   All models are CC0 / free-license:
     - Soldier.glb   — three.js examples character (Mixamo origin)
     - sniper-rifle  — Quaternius "50 Low-poly Guns" (sniperrifle-2)
     - assault-rifle — Quaternius "50 Low-poly Guns" (assaultrifle2-1)

   This file is pure data + pure functions, so Node tests can
   validate it without a browser.
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  ST.THREE3D = {
    VERSION: '1.1.0',
    PREF_KEY: 'sniper_tutor_3d_prefs_v1',

    /* Library scripts (classic builds, load via <script>, CORS-open CDNs) */
    LIB: {
      three:       'https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js',
      gltfLoader:  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r147/examples/js/loaders/GLTFLoader.js'
    },

    /* ---------------- Model registry ---------------- */
    MODELS: {
      person: {
        key: 'person',
        label: 'Soldier — rigged person',
        local: 'assets/models/Soldier.glb',
        cdn:   'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r147/examples/models/gltf/Soldier.glb',
        source: 'three.js examples / Mixamo',
        license: 'Free demo asset of the three.js project',
        /* normalize to a real 1.80 m person */
        targetHeight: 1.80,
        /* animation clip names shipped inside the GLB */
        anim: { idle: 'Idle', walk: 'Walk', run: 'Run', tpose: 'TPose' },
        /* Mixamo bone names (note the "mixamorig:" prefix with a colon) */
        bones: {
          spine1:      'mixamorig:Spine1',
          spine2:      'mixamorig:Spine2',
          neck:        'mixamorig:Neck',
          rightArm:    'mixamorig:RightArm',
          rightForeArm:'mixamorig:RightForeArm',
          rightHand:   'mixamorig:RightHand',
          leftArm:     'mixamorig:LeftArm',
          leftForeArm: 'mixamorig:LeftForeArm',
          leftHand:    'mixamorig:LeftHand'
        },
        /* set true after visual check if the model faces backwards */
        facingFlip: false
      },

      SR: {
        key: 'SR',
        label: 'Bolt sniper rifle',
        local: 'assets/models/sniper-rifle.glb',
        cdn:   'https://cdn.jsdelivr.net/gh/Touhid-HZ/shooter-asset-library@main/assets/weapons/q-guns50-sniperrifle-2.glb',
        source: 'Quaternius "50 Low-poly Guns"',
        license: 'CC0 1.0 Universal',
        /* normalize to a real ~1.18 m sniper rifle (barrel axis) */
        targetLength: 1.18,
        /* VISUALLY VERIFIED (ground-truth render + VLM check): the model's
           +X end is the MUZZLE (thin barrel tip) and the -X end is the
           stock/butt — so NO axis flip; +X is rotated onto the rig's
           forward (-Z) axis so the barrel points downrange.           */
        axisFlip: false,
        /* Anchors as fractions of the model long-axis half-extent, along
           the ORIGINAL +X axis (muzzle side = POSITIVE, butt side =
           NEGATIVE — verified by rendering the raw GLB end-on):
           gripFrac  — right hand wraps the trigger grip here (near butt)
           foreFrac  — left support hand grabs the handguard here
           muzzleFrac — barrel tip (tracer / muzzle flash origin) */
        anchors: { gripFrac: -0.49, foreFrac: 0.24, muzzleFrac: 1.0 }
      },

      AR: {
        key: 'AR',
        label: 'Automatic assault rifle',
        local: 'assets/models/assault-rifle.glb',
        cdn:   'https://cdn.jsdelivr.net/gh/Touhid-HZ/shooter-asset-library@main/assets/weapons/q-guns50-assaultrifle2-1.glb',
        source: 'Quaternius "50 Low-poly Guns"',
        license: 'CC0 1.0 Universal',
        targetLength: 0.88,
        /* same verified convention: +X = muzzle end, -X = stock */
        axisFlip: false,
        anchors: { gripFrac: -0.43, foreFrac: 0.32, muzzleFrac: 1.0 }
      }
    },

    /* ---------------- Grip calibration ----------------
       These numbers are the answer to "how does the person hold
       the weapon":
         1. the right FOREARM is aimed analytically at
            `rightWristTarget` (soldier-local: +X = his right, -Z = his
            front), so the wrist lands where a trigger grip sits;
         2. the rifle is parented to the right hand bone, with its
            grip anchor at the wrist and the barrel aligned to the aim
            direction (level and steady while animations play);
         3. the left forearm is aimed analytically at the rifle's
            fore-grip anchor so the support hand rides the handguard.

       Everything below is live-tunable in the "3D Models" panel and
       via the ?grip64= URL parameter (deep-merged, base64 JSON).   */
    GRIP: {
      person: {
        /* BOTH arms use exact two-link IK (shoulder→elbow→hand):
           the hands land exactly ON their targets.
           rightWristTarget: where the trigger grip (right wrist)
           should be, in soldier-local space (+X = right, -Z = front) */
        rightWristTarget: [0.20, 1.36, -0.25],
        rightHand:    { rot: [0, 0, 0] },
        leftHand:     { rot: [0, 0, 0] },
        /* spine follows the aim pitch (deg per rad of aim pitch) */
        spineFollow: 0.55,
        /* small offsets of the rifle grip from the wrist (m, rig frame) */
        handOffset: [0, 0, 0]
      },
      SR: {
        /* extra rifle rotation/pos tweaks relative to the computed
           hold (degrees / meters) */
        pos: [0, 0.02, 0],
        rot: [0, 0, 0],
        scale: 1.0
      },
      AR: {
        pos: [0, 0.01, 0],
        rot: [0, 0, 0],
        scale: 1.0
      },
      /* first-person view model placement (rifle parented to camera) */
      view: {
        pos: [0.26, -0.22, -0.5],
        rot: [2, -7, 2]
      }
    },

    /* Animation switching thresholds (m/s of soldier speed) */
    ANIM: { walkSpeed: 0.35, runSpeed: 3.4, fadeTime: 0.25 },

    /* Pure validation used by tests and by the loader before boot */
    validate() {
      const errors = [];
      const need = (cond, msg) => { if (!cond) errors.push(msg); };
      const m = this.MODELS;
      need(!!m.person && !!m.SR && !!m.AR, 'MODELS missing person/SR/AR');
      if (m.person) {
        need(/^https:\/\//.test(m.person.cdn), 'person.cdn must be https');
        need(m.person.targetHeight > 0.5 && m.person.targetHeight < 3,
             'person.targetHeight unrealistic');
        const anims = m.person.anim;
        need(anims && anims.idle && anims.walk && anims.run,
             'person.anim must define idle/walk/run');
      }
      for (const k of ['SR', 'AR']) {
        const w = m[k];
        need(!!w, 'missing weapon ' + k);
        if (w) {
          need(/^https:\/\//.test(w.cdn), k + '.cdn must be https');
          need(w.targetLength > 0.3 && w.targetLength < 2.5,
               k + '.targetLength unrealistic');
          const a = w.anchors || {};
          need(typeof a.gripFrac === 'number' && typeof a.foreFrac === 'number'
               && typeof a.muzzleFrac === 'number',
               k + '.anchors incomplete');
        }
      }
      const g = this.GRIP;
      need(g && g.person && g.SR && g.AR && g.view, 'GRIP sections missing');
      const vecOk = (v, n) => Array.isArray(v) && v.length === n && v.every(x => typeof x === 'number' && isFinite(x));
      if (g.person) {
        for (const chain of ['rightHand', 'leftHand']) {
          need(g.person[chain] && vecOk(g.person[chain].rot, 3),
               'GRIP.person.' + chain + '.rot must be 3 finite numbers');
        }
        need(vecOk(g.person.rightWristTarget, 3), 'GRIP.person.rightWristTarget must be vec3');
        need(vecOk(g.person.handOffset, 3), 'GRIP.person.handOffset must be vec3');
      }
      for (const k of ['SR', 'AR']) {
        if (g[k]) {
          need(vecOk(g[k].pos, 3) && vecOk(g[k].rot, 3), 'GRIP.' + k + ' pos/rot must be vec3');
          need(g[k].scale > 0.2 && g[k].scale < 4, 'GRIP.' + k + '.scale out of range');
        }
      }
      if (g.view) need(vecOk(g.view.pos, 3) && vecOk(g.view.rot, 3), 'GRIP.view must be vec3s');
      return { ok: errors.length === 0, errors };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
