/* ============================================================
   render/three3d/weapon3d.js — real 3D rifles in the hand

   Each weapon is a small assembly:
     rig   (Object3D)  — parented either to the person's right-hand
                         bone (third person) or to the camera
                         (first-person view model)
     inner (Object3D)  — carries the normalized GLB (real size,
                         barrel on the forward -Z axis) plus anchors:
       gripAnchor   — point the right wrist sits on (trigger grip)
       foreGripAnchor — point the left support hand grabs
       muzzleAnchor — barrel tip: muzzle flash / tracer origin

   The grip numbers (pos/rot/scale tweaks) are applied EVERY frame
   from grip3d, so the calibration sliders update live.
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  function eulerDeg(d) {
    return new THREE.Euler(
      THREE.MathUtils.degToRad(d[0]), THREE.MathUtils.degToRad(d[1]),
      THREE.MathUtils.degToRad(d[2]), 'XYZ');
  }

  function create(loaded) {
    const spec = loaded.spec;
    const norm = loaded.normalized;          /* {inner, scale, box, size} */
    const inner = norm.inner;
    const rig = new THREE.Object3D();
    rig.add(inner);

    loaded.scene.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; }
    });

    /* anchors along the ORIGINAL long axis (X for these rifles),
       expressed as fractions of the long-axis extent */
    const box = norm.box, size = norm.size;
    const longIdx = 0;                        /* rifles are long on X */
    const cMin = [box.min.x, box.min.y, box.min.z];
    const cMax = [box.max.x, box.max.y, box.max.z];
    const center = [0, 1, 2].map((i) => (cMin[i] + cMax[i]) / 2);
    const halfLong = (cMax[longIdx] - cMin[longIdx]) / 2;

    function anchorAt(frac) {
      const a = new THREE.Object3D();
      const p = [center[0], center[1], center[2]];
      p[longIdx] = center[longIdx] + frac * halfLong;
      a.position.set(p[0], p[1], p[2]);
      return a;                               /* inner-local (original) frame */
    }
    const gripAnchor = anchorAt(spec.anchors.gripFrac);
    const foreGripAnchor = anchorAt(spec.anchors.foreFrac);
    const muzzleAnchor = anchorAt(spec.anchors.muzzleFrac);
    inner.add(gripAnchor, foreGripAnchor, muzzleAnchor);

    let kick = 0;                              /* recoil impulse 0..1 */

    /* Re-applies the rifle transform relative to the hand bone:
       the GRIP anchor is parked at the rig origin (the wrist) and
       the weapon-specific tweak offsets from grip3d are added.
       Must fully reset the transform first — this runs every frame.

       SCALE NOTE: the person model carries its own cm→m node scale
       (e.g. 0.01) on the Character root — the hand bone chain inherits
       it. To keep the rifle at its REAL size in world space we divide
       by the rig's current world scale (`chain`).                       */
    const _wsv = () => new THREE.Vector3();

    function placeOnHand() {
      const grip = ST.grip3d.getGrip()[spec.key] || { pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 };
      const personGrip = ST.grip3d.getGrip().person;
      rig.updateWorldMatrix(true, false);
      const chain = 1 / Math.max(1e-6, rig.getWorldScale(_wsv()).x || 1e-6);
      const s = norm.scale * chain * (grip.scale || 1);
      inner.quaternion.copy(norm.rot);                 /* reset */
      const g0 = gripAnchor.position.clone();          /* original frame */
      const rotated = g0.clone()
        .applyQuaternion(inner.quaternion).multiplyScalar(s);  /* rig frame */
      const off = new THREE.Vector3(...(personGrip.handOffset || [0, 0, 0]))
        .add(new THREE.Vector3(...grip.pos))
        .multiplyScalar(chain);
      inner.position.copy(rotated.negate().add(off));
      const rot = [grip.rot[0] + kick * 14, grip.rot[1], grip.rot[2]];
      inner.quaternion.multiply(new THREE.Quaternion().setFromEuler(eulerDeg(rot)));
      inner.scale.setScalar(s);
    }

    /* First-person view model placement (parented to the camera). */
    function placeViewModel() {
      const view = ST.grip3d.getGrip().view;
      rig.position.set(...view.pos);
      rig.quaternion.setFromEuler(eulerDeg(view.rot));
      inner.position.set(0, 0, 0);
      inner.quaternion.copy(norm.rot);
      inner.scale.setScalar(norm.scale);
    }

    const api = {
      key: spec.key, spec, rig, inner, loaded,
      gripAnchor, foreGripAnchor, muzzleAnchor,
      placeOnHand, placeViewModel,
      attachToHand(handBone) {
        if (rig.parent) rig.parent.remove(rig);
        handBone.add(rig);
        rig.position.set(0, 0, 0);
        rig.rotation.set(0, 0, 0);
      },
      attachToCamera(camera) {
        if (rig.parent) rig.parent.remove(rig);
        camera.add(rig);
      },
      detach() { if (rig.parent) rig.parent.remove(rig); },
      setKick(v) { kick = Math.max(kick, v); },
      decayKick(dt) { kick = Math.max(0, kick - dt * 6); },
      getKick() { return kick; },
      sourceUsed: loaded.sourceUsed
    };
    return api;
  }

  ST.weapon3d = { create };
})(typeof window !== 'undefined' ? window : globalThis);
