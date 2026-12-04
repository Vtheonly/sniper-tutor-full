/* ============================================================
   render/three3d/grip3d.js — THE "person holds the weapon" engine

   How a rigged person model holds a real rifle model:
     1. Parent the rifle to the person's RIGHT HAND bone
        (the wrist joint drives the weapon — standard technique
         used by real games: weapon = child of hand bone).
     2. Place the rifle's *grip anchor* exactly at the wrist, and
        rotate the whole weapon so the barrel points along the
        aim direction (world-aligned, so it stays steady).
     3. Override the right-arm chain rotations to a fixed "carry"
        pose so the wrist (and therefore the rifle) stays steady
        even while the Idle/Walk/Run animations play.
     4. Aim the LEFT forearm analytically at the rifle's
        fore-grip anchor, so the support hand rides the handguard.

   All calibration numbers come from ST.THREE3D.GRIP, can be
   tuned live in the "3D Models" panel, stored in localStorage,
   shared via ?grip64=<base64 json> URL, or exported as JSON.

   The parsing/merging helpers at the top are PURE and are unit
   tested from Node (tests/run-tests.js).
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  /* ---------------- Pure helpers (Node-testable) ---------------- */

  function deepMerge(base, patch) {
    if (patch === null || patch === undefined) return base;
    if (Array.isArray(base) && Array.isArray(patch)) return patch.slice();
    if (typeof base !== 'object' || base === null) return patch;
    if (typeof patch !== 'object' || Array.isArray(patch)) return patch;
    const out = {};
    for (const k of Object.keys(base)) out[k] = deepMerge(base[k], patch[k]);
    for (const k of Object.keys(patch)) if (!(k in out)) out[k] = patch[k];
    return out;
  }

  /* Decode a ?grip64=<base64 JSON> override query string.
     Returns { grip, errors } — grip is null when invalid. */
  function parseGripOverride(query) {
    if (typeof query !== 'string' || !query) return { grip: null, errors: [] };
    const m = query.match(/grip64=([^&]+)/);
    if (!m) return { grip: null, errors: [] };
    let json = '';
    try {
      json = decodeURIComponent(m[1]);
      // tolerate both URI-encoded base64 and raw
      json = typeof atob === 'function'
        ? atob(json.replace(/-/g, '+').replace(/_/g, '/'))
        : Buffer.from(json.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    } catch (e) {
      return { grip: null, errors: ['grip64: base64 decode failed'] };
    }
    let obj = null;
    try { obj = JSON.parse(json); }
    catch (e) { return { grip: null, errors: ['grip64: JSON parse failed'] }; }
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
      return { grip: null, errors: ['grip64: payload must be an object'] };
    }
    return { grip: obj, errors: [] };
  }

  /* ---------------- Grip state (defaults + user + URL) ---------------- */
  const userGrip = ST.storage && ST.storage.safeLoad
    ? (ST.storage.safeLoad(T3.PREF_KEY + ':grip', null) || {})
    : {};
  const urlOverride = (typeof location !== 'undefined')
    ? parseGripOverride(location.search).grip
    : null;

  let grip = deepMerge(T3.GRIP, deepMerge(userGrip, urlOverride));

  function getGrip() { return grip; }
  function setUserGrip(patch) {
    const merged = deepMerge(userGrip, patch);
    try {
      if (ST.storage && ST.storage.safeSave) {
        ST.storage.safeSave(T3.PREF_KEY + ':grip', merged);
      }
    } catch (e) { /* storage may be unavailable (file:// private mode) */ }
    Object.keys(userGrip).forEach((k) => delete userGrip[k]);
    Object.assign(userGrip, merged);
    grip = deepMerge(T3.GRIP, deepMerge(userGrip, urlOverride));
  }
  function resetUserGrip() {
    try {
      if (ST.storage && ST.storage.safeSave) ST.storage.safeSave(T3.PREF_KEY + ':grip', {});
    } catch (e) { /* ignore */ }
    Object.keys(userGrip).forEach((k) => delete userGrip[k]);
    grip = deepMerge(T3.GRIP, urlOverride);
  }
  function exportGripJSON() {
    const share = deepMerge({}, grip);
    return JSON.stringify(share, null, 2);
  }

  /* ---------------- THREE-dependent hold engine ---------------- */
  /* scratch objects are created lazily: three.js itself is loaded
     asynchronously by loader3d AFTER this module has been parsed */
  const lazy = {
    qw: null, qp: null, cur: null, dir: null, rot: null, m4: null,
    zero: null, up: null,
    init() {
      if (this.qw || typeof root.THREE === 'undefined') return !!this.qw;
      this.qw = new THREE.Quaternion();
      this.qp = new THREE.Quaternion();
      this.cur = new THREE.Vector3();
      this.dir = new THREE.Vector3();
      this.rot = new THREE.Quaternion();
      this.m4 = new THREE.Matrix4();
      this.zero = new THREE.Vector3(0, 0, 0);
      this.up = new THREE.Vector3(0, 1, 0);
      return true;
    }
  };
  const has3D = () => lazy.init();

  /* Rotate `bone` (whose local +Y runs along the bone, Mixamo style)
     so that its bone axis points at `worldTarget`, rolling minimally.
     Parents' current transforms are respected. */
  function aimBoneAt(bone, worldTarget) {
    if (!has3D()) return;
    bone.updateWorldMatrix(true, false);
    bone.getWorldQuaternion(lazy.qw);
    lazy.cur.set(0, 1, 0).applyQuaternion(lazy.qw).normalize();
    bone.getWorldPosition(lazy.dir);
    lazy.dir.subVectors(worldTarget, lazy.dir);
    if (lazy.dir.lengthSq() < 1e-8) return;
    lazy.dir.normalize();
    lazy.rot.setFromUnitVectors(lazy.cur, lazy.dir);
    bone.parent.getWorldQuaternion(lazy.qp);
    lazy.qp.invert().multiply(lazy.rot).multiply(lazy.qw);
    bone.quaternion.copy(lazy.qp);
  }

  /* Fixed local rotation override (degrees) on a bone. */
  function poseBone(bone, rotDeg) {
    if (!has3D() || !bone) return;
    bone.quaternion.setFromEuler(new THREE.Euler(
      THREE.MathUtils.degToRad(rotDeg[0]),
      THREE.MathUtils.degToRad(rotDeg[1]),
      THREE.MathUtils.degToRad(rotDeg[2]),
      'XYZ'
    ));
  }

  /* Align the rifle rig (child of the right-hand bone) so the
     barrel follows the aim direction with a level roll. */
  function alignRigToAim(rig, handBone, aimDirWorld) {
    if (!has3D()) return;
    handBone.updateWorldMatrix(true, false);
    handBone.getWorldQuaternion(lazy.qw);
    lazy.m4.lookAt(lazy.zero, aimDirWorld, lazy.up);
    lazy.rot.setFromRotationMatrix(lazy.m4);
    lazy.qw.invert().multiply(lazy.rot);
    rig.quaternion.copy(lazy.qw);
  }

  /* ---------- exact two-link arm IK ----------
     Given shoulder S, desired hand H, upper-arm length a and
     forearm length b, the elbow sits on the circle around the S→H
     line: x = (d² + a² − b²) / 2d along the line, h = √(a² − x²)
     sideways, bent toward `bendHint` (e.g. down/back = natural). */
  function solveElbow(S, H, a, b, bendHint) {
    const u = new THREE.Vector3().subVectors(H, S);
    const d = Math.max(1e-4, u.length());
    u.divideScalar(d);
    const x = Math.min(a, Math.max(-a, (d * d + a * a - b * b) / (2 * d)));
    const h = Math.sqrt(Math.max(0, a * a - x * x));
    let n = new THREE.Vector3().copy(bendHint)
      .addScaledVector(u, -bendHint.dot(u));
    if (n.lengthSq() < 1e-6) {
      n.set(u.y, u.z, u.x);                       /* any perpendicular */
      n.addScaledVector(u, -n.dot(u));
    }
    n.normalize();
    return S.clone().addScaledVector(u, x).addScaledVector(n, h);
  }

  function boneDist(b1, b2) {
    const p1 = b1.getWorldPosition(new THREE.Vector3());
    const p2 = b2.getWorldPosition(new THREE.Vector3());
    return Math.max(1e-3, p1.distanceTo(p2));
  }

  /* The full hold: EXACT two-link IK for both arms + rifle on the
     hand bone. `ctx` = { soldier, handBone, rig, aimDir, foreGripAnchor } */
  function applyHold(ctx) {
    if (!has3D() || !ctx || !ctx.rig) return;
    const g = grip;
    const s = ctx.soldier;
    const holdEnabled = !(s && s.previewTPose);
    const bones = s ? s.bones : null;
    const back = s && s.group ? new THREE.Vector3(0, -1, 0) : null;

    /* 1 — RIGHT arm: exact IK reach for the trigger hand.
           The wrist lands exactly ON the wrist target (soldier-local:
           +X = his right, -Z = his front). The rifle's grip anchor
           parks at that wrist. Elbow bends down/back = natural. */
    if (holdEnabled && bones) {
      const root = s.group;
      const H = new THREE.Vector3(
        g.person.rightWristTarget[0], g.person.rightWristTarget[1],
        g.person.rightWristTarget[2]
      ).applyMatrix4(root.matrixWorld);   /* soldier-local -> world */
      const S = bones.rightArm.getWorldPosition(new THREE.Vector3());
      const a = boneDist(bones.rightArm, bones.rightForeArm);
      const b = boneDist(bones.rightForeArm, bones.rightHand);
      const elbowPt = solveElbow(S, H, a, b, back);
      aimBoneAt(bones.rightArm, elbowPt);
      aimBoneAt(bones.rightForeArm, H);
      if (g.person.rightHand && g.person.rightHand.rot) {
        poseBone(bones.rightHand, g.person.rightHand.rot);
      }
    }

    /* 2 — rifle on the hand: barrel aligned with the aim direction */
    const handBone = ctx.handBone;
    alignRigToAim(ctx.rig, handBone, ctx.aimDir);

    /* 3 — LEFT arm: exact IK reach for the support hand onto the
           fore-grip anchor (dipped slightly below the rail so the
           hand wraps UNDER the handguard). Elbow bends down. */
    if (holdEnabled && bones && ctx.foreGripAnchor) {
      ctx.foreGripAnchor.updateWorldMatrix(true, false);
      const H = ctx.foreGripAnchor.getWorldPosition(new THREE.Vector3());
      H.y -= 0.06;
      const S = bones.leftArm.getWorldPosition(new THREE.Vector3());
      const a = boneDist(bones.leftArm, bones.leftForeArm);
      const b = boneDist(bones.leftForeArm, bones.leftHand);
      const elbowPt = solveElbow(S, H, a, b, back);
      aimBoneAt(bones.leftArm, elbowPt);
      aimBoneAt(bones.leftForeArm, H);
      if (g.person.leftHand && g.person.leftHand.rot) {
        poseBone(bones.leftHand, g.person.leftHand.rot);
      }
    }
  }

  ST.grip3d = {
    deepMerge,
    parseGripOverride,
    getGrip, setUserGrip, resetUserGrip, exportGripJSON,
    aimBoneAt, poseBone, alignRigToAim, applyHold
  };
})(typeof window !== 'undefined' ? window : globalThis);
