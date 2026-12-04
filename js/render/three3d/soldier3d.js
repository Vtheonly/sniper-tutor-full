/* ============================================================
   render/three3d/soldier3d.js — the real 3D person

   Wraps the downloaded rigged Soldier GLB:
     - real skinning animation (Idle / Walk / Run) driven by the
       tutor's player speed, with smooth crossfades
     - bone access (right hand = weapon mount point)
     - root placement: world x/z, facing yaw, crouch dip, lean roll
     - spine follows the aim pitch so the shooter looks where the
       rifle points
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  function create(loaded) {
    const spec = loaded.spec;
    const model = loaded.scene;

    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true;
        o.frustumCulled = false;      /* skinned meshes bounce around
                                          when frustum-culled at bounds */
      }
    });

    const group = new THREE.Group();   /* root we can position freely */
    group.add(model);

    /* ---- bones ---- */
    const B = spec.bones;
    const bones = {
      spine1:      ST.loader3d.findBone(model, [B.spine1, 'Spine1']),
      spine2:      ST.loader3d.findBone(model, [B.spine2, 'Spine2']),
      neck:        ST.loader3d.findBone(model, [B.neck, 'Neck']),
      rightArm:    ST.loader3d.findBone(model, [B.rightArm, 'RightArm']),
      rightForeArm:ST.loader3d.findBone(model, [B.rightForeArm, 'RightForeArm']),
      rightHand:   ST.loader3d.findBone(model, [B.rightHand, 'RightHand']),
      leftArm:     ST.loader3d.findBone(model, [B.leftArm, 'LeftArm']),
      leftForeArm: ST.loader3d.findBone(model, [B.leftForeArm, 'LeftForeArm']),
      leftHand:    ST.loader3d.findBone(model, [B.leftHand, 'LeftHand'])
    };
    const missing = Object.keys(bones).filter((k) => !bones[k]);

    /* ---- animation ---- */
    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const key of Object.keys(spec.anim)) {
      const clip = THREE.AnimationClip.findByName(loaded.animations, spec.anim[key]);
      if (clip) actions[key] = mixer.clipAction(clip);
    }
    let current = null;
    let previewOverride = null;   /* 'idle'|'walk'|'run'|'tpose'|null (auto) */

    function setAction(name) {
      const next = actions[name];
      if (!next || next === current) return;
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(T3.ANIM.fadeTime).play();
      if (current) current.fadeOut(T3.ANIM.fadeTime);
      current = next;
    }
    if (actions.tpose) actions.tpose.play(), current = actions.tpose;

    /* Remember the animated spine2 local rotation so grip3d can
       ADD the aim-pitch lean instead of destroying the animation. */
    let spine2AnimX = bones.spine2 ? bones.spine2.rotation.x : 0;

    function update(dt, player) {
      /* pick animation from movement */
      let want;
      if (previewOverride === 'tpose' || previewOverride === 'idle' ||
          previewOverride === 'walk' || previewOverride === 'run') {
        want = previewOverride;
      } else {
        const spd = player.movingSpeed || 0;
        want = spd > T3.ANIM.runSpeed ? 'run'
          : spd > T3.ANIM.walkSpeed ? 'walk'
          : 'idle';
      }
      setAction(want);
      mixer.update(dt);
      if (bones.spine2) spine2AnimX = bones.spine2.rotation.x;
    }

    function applyAimSpine(pitch, crouchLerp) {
      if (!bones.spine2) return;
      const follow = ST.grip3d.getGrip().person.spineFollow;
      /* pitch > 0 = aiming up: tilt the torso backwards a touch */
      const bend = -pitch * follow + (crouchLerp || 0) * 0.35;
      bones.spine2.rotation.x = spine2AnimX + bend;
    }

    function place(player, state) {
      const yaw = player.yaw + (spec.facingFlip ? Math.PI : 0) + BASE_FACING;
      group.rotation.set(0, yaw, 0);
      group.rotation.order = 'YXZ';
      group.rotation.z = -(player.leanLerp || 0) * 0.14;
      group.position.set(player.x, -(player.crouchLerp || 0) * 0.22, player.z);
    }

    const api = {
      group, model, bones, mixer, actions, missing,
      update, applyAimSpine, place,
      get previewTPose() { return previewOverride === 'tpose'; },
      setPreview(kind) { previewOverride = kind; },
      sourceUsed: loaded.sourceUsed,
      spec
    };
    return api;
  }

  /* Which way the raw model faces: the three.js Soldier faces
     the camera used in its demo (-Z), our world aims +Z, so we
     rotate him 180°. Verified via visual test; flip via
     MODELS.person.facingFlip if a replacement model differs. */
  const BASE_FACING = Math.PI;

  ST.soldier3d = { create, BASE_FACING };
})(typeof window !== 'undefined' ? window : globalThis);
