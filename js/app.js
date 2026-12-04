/* ============================================================
   app.js — stage loading, main loop, resize handling, boot
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function loadStage(idx) {
    ST.input.clearAllPointers();
    state.stageIndex = Math.max(0, Math.min(ST.LESSONS.length - 1, idx));
    const lesson = ST.LESSONS[state.stageIndex];
    state.projectiles = []; state.particles = []; state.uiFx = [];
    state.lastShotReplay = null; state.replayActive = false;
    state.releaseArmed = false;
    state.reloadTimer = 0; state.reloadDuration = 0; state.swapTimer = 0;
    state.followThroughTimer = 0; state.releaseUnscopeTimer = 0;
    state.scopeLerp = 0; state.muzzleFlashTimer = 0;
    state.ammo = { ...state.maxAmmo };
    Object.assign(state.recoil, { pitchOffset: 0, yawOffset: 0, visualKick: 0, bloom: 0 });
    state.player.crouchLerp = 0; state.player.leanLerp = 0;
    state.boltCooldown = 0; state.arCooldown = 0; state.player.healTimer = 0;
    // Bug fix: the original never reset stageMeta between stages, so stale
    // values (pattern, lastPreScopeErrDeg…) leaked across stage switches.
    state.stageMeta = {};
    ST.ui.hideFeedback();
    lesson.setup(state);

    el.stageBadge.textContent = `${state.stageIndex + 1} / ${ST.LESSONS.length}`;
    el.stageTitle.textContent = lesson.title;
    el.instructionText.textContent = lesson.shortAction;
    el.btnPrev.disabled = state.stageIndex === 0;
    el.btnNext.disabled = state.stageIndex === ST.LESSONS.length - 1;

    ST.nav.renderStageStepper();
    ST.ui.renderQuickControls();
    ST.ui.updateInsetVisibility();
    ST.ui.updateHudStatus();
    ST.ui.applyHudLayout();
    ST.ui.updatePcHints();
    ST.ui.syncTopbarControls();
    if (state.sheetOpen) ST.ui.renderSheetContent();
  }

  function stepSimulation(dt) {
    if (state.muzzleFlashTimer > 0) state.muzzleFlashTimer = Math.max(0, state.muzzleFlashTimer - dt);

    ST.input.autoFireTick();
    ST.input.keyboardTick(dt);
    ST.sim.stepPlayer(dt);
    ST.sim.stepTargetMotion(dt);
    ST.sim.stepOpponent(dt);
    ST.sim.stepProjectiles(dt);
    ST.sim.stepParticles(dt);
    ST.sim.stepHitEffects(dt);
    ST.ui.updateHudStatus();

    if (state.replayActive && state.lastShotReplay) {
      state.replayTime += dt * 0.18;
      if (state.replayTime > state.lastShotReplay.duration + 0.18) state.replayTime = 0;
    }
  }

  function handleResize() {
    const isPortrait = window.innerHeight > window.innerWidth && window.innerWidth < 760;
    el.portraitGuard.classList.toggle('visible', isPortrait && !state.portraitBypassed);
    ST.ui.applyHudLayout();
  }

  /* Frame-rate-independent simulation loop */
  let lastTs = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    stepSimulation(dt);
    ST.render.renderMainScene(dt);
    ST.render.renderInset();
    requestAnimationFrame(frame);
  }

  function boot() {
    ST.ui.initSheetEvents();
    ST.nav.initNavBindings();
    window.addEventListener('resize', handleResize);
    loadStage(0);
    handleResize();
    requestAnimationFrame(frame);
  }

  ST.app = { loadStage, stepSimulation, handleResize, frame, boot };
  boot();
})(typeof window !== 'undefined' ? window : globalThis);
