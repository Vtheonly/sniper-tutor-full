/* ============================================================
   render/three3d/main3d.js — boots the real-3D layer and drives
   it from the tutor's simulation state each frame.

   Contract with the rest of the app:
     ST.three3d.active  — true once models are live (else 2D path)
     ST.three3d.enabled — user toggle (top bar "3D" button / panel)
     ST.three3d.renderFrame({ basis, W, H, dt }) — called from
       render/scene.js instead of the legacy 2D scenery when active.
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  ST.three3d = {
    active: false,
    enabled: true,
    error: null,
    stats: { fps: 0, frames: 0, sourcePerson: '', sourceSR: '', sourceAR: '' },
    toggle() {
      this.enabled = !this.enabled;
      if (ST.panel3d && ST.panel3d.syncToggleState) ST.panel3d.syncToggleState();
    }
  };

  let renderer = null, world = null, soldier = null, camera = null;
  let weapons = null;                       /* { SR, AR } */
  let lastFlashTimer = 0;
  let lastWeaponKey = null, lastMode = null;
  const tmpA = () => new THREE.Vector3();
  const tmpB = () => new THREE.Vector3();

  function boot() {
    const canvas = document.getElementById('glCanvas');
    if (!canvas || !window.WebGLRenderingContext) {
      ST.three3d.error = 'WebGL unavailable';
      return Promise.resolve(null);
    }

    return ST.loader3d.loadModels((key, tag, ev) => {
      if (ST.panel3d && ST.panel3d.onProgress) {
        ST.panel3d.onProgress(key, tag, ev && ev.loaded, ev && ev.total);
      }
    }).then((models) => {
      /* let three.js create the GL context itself — a manual
         getContext() with different attributes would poison it */
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if (THREE.sRGBEncoding !== undefined) renderer.outputEncoding = THREE.sRGBEncoding;

      camera = new THREE.PerspectiveCamera(54, 1, 0.05, 900);
      world = ST.world3d.create(renderer);
      /* the camera must live IN the scene so its children render —
         the first-person rifle view model is parented to the camera */
      world.scene.add(camera);
      soldier = ST.soldier3d.create(models.person);
      weapons = { SR: ST.weapon3d.create(models.SR), AR: ST.weapon3d.create(models.AR) };

      /* the person joins the 3D world; the rifle rig rides on his
         right-hand bone, so it joins automatically */
      world.scene.add(soldier.group);

      ST.three3d.stats.sourcePerson = models.person.sourceUsed;
      ST.three3d.stats.sourceSR = models.SR.sourceUsed;
      ST.three3d.stats.sourceAR = models.AR.sourceUsed;

      if (soldier.missing && soldier.missing.length) {
        console.warn('[three3d] bones not found:', soldier.missing.join(', '));
      }

      /* parent the active rifle to the person's right hand */
      weapons[ST.state.weapon].attachToHand(soldier.bones.rightHand);

      if (ST.panel3d && ST.panel3d.onReady) {
        ST.panel3d.onReady({ person: models.person, SR: models.SR, AR: models.AR });
      }
      ST.three3d.active = true;
      return ST.three3d;
    }).catch((err) => {
      ST.three3d.error = (err && err.message) || String(err);
      console.warn('[three3d] falling back to 2D renderer:', ST.three3d.error);
      return null;
    });
  }

  /* Which weapon rig is where this frame (hand / camera / parked). */
  function arrangeWeapon(state, tpp) {
    const key = state.weapon || 'SR';
    const mode = tpp ? 'hand' : (state.scoped ? 'parked' : 'camera');
    const w = weapons[key];
    if (key !== lastWeaponKey || mode !== lastMode) {
      for (const k of Object.keys(weapons)) {
        if (k !== key) weapons[k].detach();
      }
      if (mode === 'hand') w.attachToHand(soldier.bones.rightHand);
      else if (mode === 'camera') w.attachToCamera(camera);
      else w.detach();
      lastWeaponKey = key; lastMode = mode;
    }
    return { w, key, mode };
  }

  function renderFrame(ctx) {
    if (!ST.three3d.active || !renderer) return false;
    const state = ST.state;
    const basis = ctx.basis;

    /* keep the WebGL canvas matched to the layout */
    const W = ctx.W, H = ctx.H;
    if (canvasW !== W || canvasH !== H) {
      canvasW = W; canvasH = H;
      renderer.setSize(W, H, false);
      camera.aspect = W / Math.max(1, H);
    }
    camera.updateProjectionMatrix();

    /* camera follows the very same basis the 2D renderer used */
    camera.position.set(basis.camPos.x, basis.camPos.y, basis.camPos.z);
    const look = tmpA().set(basis.camPos.x + basis.forward.x * 10,
                            basis.camPos.y + basis.forward.y * 10,
                            basis.camPos.z + basis.forward.z * 10);
    camera.up.set(basis.up.x, basis.up.y, basis.up.z);
    camera.lookAt(look);
    camera.fov = THREE.MathUtils.radToDeg(ctx.fovRad || ST.SCOPE_FOV[1]);
    camera.updateProjectionMatrix();

    const tpp = !state.scoped && state.viewMode === 'TPP';
    const soldierVisible = tpp;
    soldier.group.visible = soldierVisible;

    const { w, mode } = arrangeWeapon(state, tpp);

    if (soldierVisible) {
      soldier.update(ctx.dt || 0.016, state.player);
      soldier.applyAimSpine(state.player.pitch, state.player.crouchLerp);
      soldier.place(state.player, state);
    }

    const aimDir = tmpB().set(basis.forward.x, basis.forward.y, basis.forward.z).normalize();

    if (mode === 'hand') {
      w.placeOnHand();
      ST.grip3d.applyHold({
        soldier, handBone: soldier.bones.rightHand, rig: w.rig,
        aimDir, foreGripAnchor: w.foreGripAnchor, weaponKey: w.key
      });
    } else if (mode === 'camera') {
      w.placeViewModel();
    }

    /* recoil kick + muzzle flash on the rising edge of the timer */
    const flashOn = state.muzzleFlashTimer > 0 && !state.suppressor;
    if (state.muzzleFlashTimer > 0 && lastFlashTimer <= 0) {
      w.setKick(1);
    }
    lastFlashTimer = state.muzzleFlashTimer;
    w.decayKick(ctx.dt || 0.016);

    world.syncTargets(state);
    world.syncTracers(state.projectiles || []);
    world.syncParticles(state.particles || []);

    let muzzlePos = null;
    if (mode === 'hand') {
      w.muzzleAnchor.updateWorldMatrix(true, false);
      muzzlePos = w.muzzleAnchor.getWorldPosition(tmpA());
    } else {
      const mz = ST.sim.getMuzzleWorldPos();
      muzzlePos = tmpA().set(mz.x, mz.y, mz.z);
    }
    world.setMuzzleFlash(flashOn, muzzlePos);

    /* optional debug hook: ?debug=1 or ST.three3d.debugView = fn —
       lets you freeze the camera anywhere for calibration shots */
    if (ST.three3d.debugView) {
      try { ST.three3d.debugView(camera, world.scene, { basis, tpp, mode }); }
      catch (e) { /* never break the game loop for a debug hook */ }
    }

    renderer.render(world.scene, camera);
    ST.three3d.stats.frames++;
    return true;
  }

  let canvasW = 0, canvasH = 0;

  ST.three3d.boot = boot;
  ST.three3d.renderFrame = renderFrame;
  ST.three3d.getScene = () => world && world.scene;
  ST.three3d.getSoldier = () => soldier;
  ST.three3d.getWeapons = () => weapons;

  boot();
})(typeof window !== 'undefined' ? window : globalThis);
