/* ============================================================
   ui/input.js — PC mouse-lock + drag-aim + keyboard controls,
   plus multi-touch pointer events & optional phone gyroscope
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp } = ST.math;
  const state = ST.state, el = ST.el;

  const activePointers = new Map();
  const joyVec = { x: 0, y: 0 };
  const kbVec = { x: 0, y: 0 };
  const kbKeys = new Set();
  const pressTimers = new Map();
  const keyPresses = new Map();

  let pcMouseLeftHeld = false;
  let pcSpaceHeld = false;
  let pcScopePressTime = 0;
  let ignoreFirstLockMove = false;
  let wheelDebounceAt = 0;

  function gameplayBlocked() { return state.sheetOpen || state.hudEditing || state.modelsOpen; }

  function isKeyboardMoving() {
    return kbKeys.has('w') || kbKeys.has('a') || kbKeys.has('s') || kbKeys.has('d');
  }
  function getMoveVector() { return isKeyboardMoving() ? kbVec : joyVec; }

  function exitPointerLock() {
    try {
      if (document.pointerLockElement === el.playSurface && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch { /* ignore */ }
  }

  function requestPointerLockSafe() {
    if (state.pcAimMode !== 'lock' || gameplayBlocked()) return;
    try {
      if (el.playSurface.requestPointerLock) {
        const res = el.playSurface.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(pointerLockFailed);
      } else { pointerLockFailed(); }
    } catch { pointerLockFailed(); }
  }

  function pointerLockFailed() {
    state.pcAimMode = 'drag';
    ST.ui.syncTopbarControls();
    ST.ui.updateHudStatus();
    ST.ui.showFeedback('warn', 'Mouse capture unavailable', 'Drag the range to aim; F scopes and Space fires. You can try Mouse: Lock again from the toolbar.');
  }
  document.addEventListener('pointerlockerror', pointerLockFailed);

  function clearAllPointers() {
    const scopeHeld = keyPresses.has('f') || pcScopePressTime > 0 ||
      [...activePointers.values()].some(ptr => ptr.role === 'scopeBtn');
    if (scopeHeld && state.scopeMode !== 'tap') state.scoped = false;
    pcScopePressTime = 0;
    keyPresses.clear();
    activePointers.clear();
    pressTimers.clear();
    state.player.lean = 0;
    pcMouseLeftHeld = false;
    pcSpaceHeld = false;
    joyVec.x = 0; joyVec.y = 0;
    kbVec.x = 0; kbVec.y = 0;
    kbKeys.clear();
    el.joyKnob.style.transform = 'translate(0px, 0px)';
    if (state.releaseArmed) {
      state.releaseArmed = false;
      if (state.fireMode === 'release') state.scoped = false;
    }
    ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
  }

  window.addEventListener('blur', () => { clearAllPointers(); exitPointerLock(); });
  // Focusing a menu control must also cancel movement already held on the range.
  window.addEventListener('focusin', (e) => {
    if (e.target.closest('input, textarea, select, [contenteditable], button, a')) clearAllPointers();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearAllPointers(); });
  window.addEventListener('orientationchange', () => { clearAllPointers(); setTimeout(ST.app.handleResize, 120); });
  el.playSurface.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === el.playSurface;
    state.pointerLocked = locked;
    if (locked && gameplayBlocked()) { exitPointerLock(); return; }
    ignoreFirstLockMove = locked;
    if (!locked) {
      pcMouseLeftHeld = false;
      clearAllPointers();
    } else {
      activePointers.clear();
    }
    ST.ui.updatePcHints();
    ST.ui.updateHudStatus();
  });

  /* ---------- Pointer Lock mouse events (PC FPS Aim) ---------- */
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== el.playSurface || gameplayBlocked()) return;
    if (ignoreFirstLockMove) { ignoreFirstLockMove = false; return; }
    if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
    const isAdsDrag = pcMouseLeftHeld || state.releaseArmed;
    rotateAimByPixels(e.movementX, e.movementY, isAdsDrag);
  });

  window.addEventListener('mousedown', (e) => {
    if (document.pointerLockElement !== el.playSurface || gameplayBlocked()) return;
    ST.audio.unlock();
    if (e.button === 0) {
      pcMouseLeftHeld = true;
      pressFire(true, null);
    } else if (e.button === 2) {
      if (state.fireMode === 'release' && state.releaseArmed) {
        cancelReleaseShot(false);
      } else {
        pcScopePressTime = performance.now();
        toggleScope(state.scopeMode === 'hold' ? true : !state.scoped);
      }
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (document.pointerLockElement !== el.playSurface) return;
    if (e.button === 0) {
      pcMouseLeftHeld = false;
      if (state.releaseArmed && !pcSpaceHeld) releaseFire(false);
    } else if (e.button === 2) {
      const held = performance.now() - pcScopePressTime;
      pcScopePressTime = 0;
      if (state.scopeMode === 'hold' || (state.scopeMode === 'mixed' && held >= 220)) {
        toggleScope(false);
      }
    }
  });

  el.playSurface.addEventListener('wheel', (e) => {
    if (gameplayBlocked()) return;
    if (e.target.closest('#sideSheet, #threePanel')) return;
    const now = performance.now();
    if (now - wheelDebounceAt < 180) return;
    if (state.weapon === 'SR' && (state.scoped || state.stageIndex === 4 || state.stageIndex === 9)) {
      e.preventDefault();
      wheelDebounceAt = now;
      state.scopeMag = state.scopeMag === 8 ? 4 : 8;
      ST.ui.updateHudStatus();
      ST.ui.renderQuickControls();
    }
  }, { passive: false });

  /* ---------- Non-locked pointer & touch handling ---------- */
  el.playSurface.addEventListener('pointerdown', (e) => {
    ST.audio.unlock();
    if (document.pointerLockElement === el.playSurface) return;
    if (state.sheetOpen || state.modelsOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    if (e.target.closest('#sideSheet, #editorToolbar, #stageQuickControls, #feedbackBanner, #insetPanel, #threePanel')) return;
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const ctrlEl = e.target.closest('.hud-control');
    if (state.hudEditing) {
      if (ctrlEl && ctrlEl.dataset.ctrl) {
        e.preventDefault();
        ST.ui.selectEditorControl(ctrlEl.dataset.ctrl);
        try { ctrlEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        activePointers.set(e.pointerId, { role: 'editDrag', ctrlId: ctrlEl.dataset.ctrl, lastX: e.clientX, lastY: e.clientY });
      }
      return;
    }
    if (ctrlEl) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault(); handleControlDown(e, ctrlEl); return;
    }
    if (e.pointerType === 'mouse' && e.button === 2) {
      e.preventDefault();
      pressTimers.set(e.pointerId, { started: performance.now(), mode: state.scopeMode });
      activePointers.set(e.pointerId, { role: 'scopeBtn', lastX: e.clientX, lastY: e.clientY });
      if (state.releaseArmed) cancelReleaseShot();
      else toggleScope(state.scopeMode === 'hold' ? true : !state.scoped);
      return;
    }

    // Open range clicked on PC: enter Mouse Lock if enabled, AND allow drag fallback
    if (e.pointerType === 'mouse' && e.button === 0 && state.pcAimMode === 'lock') {
      requestPointerLockSafe();
    }
    e.preventDefault();
    try { el.playSurface.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    activePointers.set(e.pointerId, { role: 'aim', lastX: e.clientX, lastY: e.clientY });
  });

  function handleControlDown(e, ctrlEl) {
    const id = ctrlEl.id;
    try { ctrlEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (id === 'joyMove') {
      activePointers.set(e.pointerId, { role: 'move', el: ctrlEl });
      updateJoystickFromPointer(e, ctrlEl);
      return;
    }
    if (id === 'btnCancelRelease') { cancelReleaseShot(); return; }
    if (id === 'btnRecenterGyro') {
      state.gyroBaseline = state.gyroLast ? { ...state.gyroLast } : null;
      ST.ui.showFeedback('good', 'Gyro Recentered', 'Current phone angle set as neutral.');
      return;
    }
    if (id === 'btnScope') {
      pressTimers.set(e.pointerId, { started: performance.now(), mode: state.scopeMode });
      activePointers.set(e.pointerId, { role: 'scopeBtn', lastX: e.clientX, lastY: e.clientY });
      toggleScope(state.scopeMode === 'hold' ? true : !state.scoped);
      return;
    }
    if (id === 'btnCrouch') { state.player.crouched = !state.player.crouched; ST.ui.updateHudStatus(); return; }
    if (id === 'btnReload') { ST.sim.startReload(false); return; }
    if (id === 'btnPeekLeft' || id === 'btnPeekRight') {
      const targetLean = id === 'btnPeekLeft' ? -1 : 1;
      pressTimers.set(e.pointerId, { started: performance.now(), mode: state.leanMode });
      activePointers.set(e.pointerId, { role: 'leanBtn', targetLean, lastX: e.clientX, lastY: e.clientY });
      setLean(state.leanMode !== 'hold' && state.player.lean === targetLean ? 0 : targetLean);
      return;
    }
    if (id === 'btnWeapon') { ST.sim.switchWeapon(); return; }
    if (id === 'btnHeal') { ST.sim.healPlayer(); return; }
    if (id === 'btnFireLeft' || id === 'btnFireRight') {
      pressFire(id === 'btnFireRight', e.pointerId);
      const ptr = activePointers.get(e.pointerId);
      if (ptr) { ptr.lastX = e.clientX; ptr.lastY = e.clientY; }
    }
  }

  function pressFire(isRight = true, pointerId = null) {
    if (state.swapTimer > 0) return;
    state.releaseUnscopeTimer = 0;
    if (state.weapon === 'AR') {
      if (pointerId !== null) activePointers.set(pointerId, { role: 'arFire', canRotate: isRight, lastX: 0, lastY: 0 });
      ST.sim.attemptFireShot();
      return;
    }
    if (state.fireMode === 'release') {
      if (state.reloadTimer > 0) {
        if (state.ammo.SR > 0) { state.reloadTimer = 0; state.reloadDuration = 0; }
        else { ST.audio.playDryFire(); return; }
      }
      if (state.ammo.SR <= 0) { ST.audio.playDryFire(); ST.sim.startReload(true); return; }
      if (state.boltCooldown > 0) {
        ST.ui.showFeedback('warn', 'Cycling Bolt', 'Wait for bolt cycle before arming the next shot.');
        return;
      }
      state.releaseArmed = true;
      state.scoped = true;
      if (pointerId !== null) {
        activePointers.set(pointerId, { role: 'releaseFire', canRotate: isRight || state.camRotWhileAds, lastX: 0, lastY: 0 });
      }
      ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
    } else {
      if (pointerId !== null) activePointers.set(pointerId, { role: 'tapFire', canRotate: isRight, lastX: 0, lastY: 0 });
      ST.sim.attemptFireShot();
    }
  }

  function releaseFire(isCancel = false) {
    if (!state.releaseArmed) return;
    if (isCancel) {
      state.releaseArmed = false; state.scoped = false;
      ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
      return;
    }
    state.releaseArmed = false;
    ST.ui.applyHudLayout();
    ST.sim.attemptFireShot();
    state.releaseUnscopeTimer = 0.36;
  }

  window.addEventListener('pointermove', (e) => {
    if (document.pointerLockElement === el.playSurface) return;
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) return;
    if (ptr.role === 'editDrag') {
      const rect = el.playSurface.getBoundingClientRect();
      const cfg = state.layout[ptr.ctrlId];
      cfg.xPct = clamp(cfg.xPct + ((e.clientX - ptr.lastX) / rect.width) * 100, 4, 96);
      cfg.yPct = clamp(cfg.yPct + ((e.clientY - ptr.lastY) / rect.height) * 100, 14, 92);
      ptr.lastX = e.clientX; ptr.lastY = e.clientY;
      ST.ui.applyHudLayout();
      return;
    }
    if (ptr.role === 'move') { updateJoystickFromPointer(e, ptr.el); return; }
    const dx = e.clientX - ptr.lastX, dy = e.clientY - ptr.lastY;
    ptr.lastX = e.clientX; ptr.lastY = e.clientY;
    if (ptr.role === 'aim') rotateAimByPixels(dx, dy, false);
    else if ((ptr.role === 'releaseFire' || ptr.role === 'arFire' || ptr.role === 'tapFire') && ptr.canRotate) rotateAimByPixels(dx, dy, true);
    else if (ptr.role === 'scopeBtn' && state.camRotWhileAds) rotateAimByPixels(dx, dy, false);
    else if (ptr.role === 'leanBtn' && state.camRotWhileLean) rotateAimByPixels(dx, dy, false);
  });

  function onPointerFinish(e, isCancel) {
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) return;
    activePointers.delete(e.pointerId);
    if (ptr.role === 'editDrag') { ST.ui.saveLayoutAndPrefs(); return; }
    if (ptr.role === 'move') {
      joyVec.x = 0; joyVec.y = 0;
      el.joyKnob.style.transform = 'translate(0px,0px)';
      return;
    }
    if (ptr.role === 'scopeBtn') {
      const press = pressTimers.get(e.pointerId);
      const held = performance.now() - press.started;
      pressTimers.delete(e.pointerId);
      if (isCancel || press.mode === 'hold' || (press.mode === 'mixed' && held >= 220)) toggleScope(false);
      return;
    }
    if (ptr.role === 'leanBtn') {
      const press = pressTimers.get(e.pointerId);
      const held = performance.now() - press.started;
      pressTimers.delete(e.pointerId);
      if ((isCancel || press.mode === 'hold' || (press.mode === 'mixed' && held >= 220)) && state.player.lean === ptr.targetLean) {
        const other = [...activePointers.entries()].reverse().find(([id, p]) =>
          p.role === 'leanBtn' && pressTimers.get(id).mode !== 'tap');
        setLean(other ? other[1].targetLean : 0);
      }
      return;
    }
    if (ptr.role === 'releaseFire') {
      if (isCancel || !state.releaseArmed) {
        state.releaseArmed = false; state.scoped = false;
        ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
        return;
      }
      const cr = el.btnCancelRelease.getBoundingClientRect();
      if (!el.btnCancelRelease.classList.contains('hidden-ctrl') &&
          e.clientX >= cr.left - 8 && e.clientX <= cr.right + 8 &&
          e.clientY >= cr.top - 8 && e.clientY <= cr.bottom + 8) {
        cancelReleaseShot();
        return;
      }
      releaseFire(false);
    }
  }
  window.addEventListener('pointerup', e => onPointerFinish(e, false));
  window.addEventListener('pointercancel', e => onPointerFinish(e, true));

  function updateJoystickFromPointer(e, joyEl) {
    const rect = joyEl.getBoundingClientRect();
    const maxR = rect.width * 0.42;
    if (maxR <= 0) return;
    let dx = e.clientX - (rect.left + rect.width / 2);
    let dy = e.clientY - (rect.top + rect.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    joyVec.x = dx / maxR; joyVec.y = -dy / maxR;
    el.joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  }

  function rotateAimByPixels(dx, dy, isAdsDrag) {
    const curFov = ST.sim.getEffectiveFov();
    const fovFactor = Math.tan(curFov * 0.5) / Math.tan(ST.SCOPE_FOV[1] * 0.5);
    const sens = state.scopeLerp > 0.25 ? (isAdsDrag ? state.adsSens : state.scopeSens) : state.cameraSens;
    const radPerPx = 0.0040 * fovFactor * (0.20 + sens * 1.20);
    state.player.yaw = clamp(state.player.yaw - dx * radPerPx, -1.15, 1.15);
    state.player.pitch = clamp(state.player.pitch - dy * radPerPx, -0.42, 0.45);
  }

  function toggleScope(want) {
    if (want && (state.reloadTimer > 0 || state.swapTimer > 0)) return;
    state.releaseUnscopeTimer = 0;
    if (want && !state.scoped) {
      const t = ST.sim.findNearestActiveTarget();
      if (t) {
        const errDeg = ST.sim.angularErrorDegToTarget(t);
        state.stageMeta.lastPreScopeErrDeg = errDeg;
        if (state.stageIndex === 9) state.challengeStats.preScopeOffsets.push(errDeg);
      }
    }
    state.scoped = !!want;
    ST.ui.updateHudStatus();
  }

  function setLean(val) {
    state.player.lean = val;
    if (val !== 0 && state.peekOpensScope && !state.scoped) toggleScope(true);
    else if (val === 0 && state.peekOpensScope && state.scoped && state.fireMode === 'tap') state.scoped = false;
    ST.ui.updateHudStatus();
  }

  function cancelReleaseShot(viaSwap = false) {
    state.releaseArmed = false; state.scoped = false; state.releaseUnscopeTimer = 0;
    ST.ui.applyHudLayout(); ST.ui.updateHudStatus();
    ST.ui.showFeedback('warn', 'Release Shot Cancelled', viaSwap
      ? 'Weapon swap cancelled the armed shot—matching how players cancel in PUBG Mobile.'
      : 'Shot cancelled. (Right-Click / X / Cancel button is a PC/simulator convenience; on your phone, players switch weapons or hit the opposite trigger.)');
  }

  /* ---------- Keyboard controls (PC) ---------- */
  const KEY_AIM_SPEED = 480;
  function keyboardTick(dt) {
    if (gameplayBlocked()) { kbVec.x = 0; kbVec.y = 0; return; }
    if (kbKeys.has('ArrowLeft')) rotateAimByPixels(-KEY_AIM_SPEED * dt, 0, false);
    if (kbKeys.has('ArrowRight')) rotateAimByPixels(KEY_AIM_SPEED * dt, 0, false);
    if (kbKeys.has('ArrowUp')) rotateAimByPixels(0, -KEY_AIM_SPEED * dt, false);
    if (kbKeys.has('ArrowDown')) rotateAimByPixels(0, KEY_AIM_SPEED * dt, false);
    kbVec.y = (kbKeys.has('w') ? 1 : 0) - (kbKeys.has('s') ? 1 : 0);
    kbVec.x = (kbKeys.has('d') ? 1 : 0) - (kbKeys.has('a') ? 1 : 0);
  }

  function keyName(ev) {
    const k = ev.key;
    if (k === ' ') return ' ';
    if (k.length === 1) return k.toLowerCase();
    return k;
  }

  window.addEventListener('keydown', (ev) => {
    const k = keyName(ev);
    // Escape must still close a panel while one of its controls has focus.
    if (k !== 'Escape' && ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable], button, a')) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (state.hudEditing && k !== 'Escape') return;
    if (state.sheetOpen && !['g', 'Escape'].includes(k)) return;
    if (state.modelsOpen && k !== 'Escape') return;
    ST.audio.unlock();

    const continuous = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'];
    if (ev.repeat && !continuous.includes(k)) return;

    switch (k) {
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
      case 'w': case 'a': case 's': case 'd':
        kbKeys.add(k); ev.preventDefault(); break;
      case ' ':
        ev.preventDefault();
        if (state.hudEditing) break;
        pcSpaceHeld = true;
        pressFire(true, null);
        break;
      case 'f':
        keyPresses.set(k, { started: performance.now(), mode: state.scopeMode });
        toggleScope(state.scopeMode === 'hold' ? true : !state.scoped);
        break;
      case 'r':
        if (!state.hudEditing) ST.sim.startReload(false);
        break;
      case 'c':
        if (state.features.crouch && !state.hudEditing) {
          state.player.crouched = !state.player.crouched;
          ST.ui.updateHudStatus();
        }
        break;
      case 'q': case 'e':
        if (state.features.peek) {
          const lean = k === 'q' ? -1 : 1;
          keyPresses.set(k, { started: performance.now(), mode: state.leanMode, lean });
          setLean(state.leanMode === 'hold' ? lean : (state.player.lean === lean ? 0 : lean));
        }
        break;
      case 'v': case '1': case '2':
        if (state.features.weaponSwitch && !state.hudEditing) ST.sim.switchWeapon();
        break;
      case 'x':
        if (state.releaseArmed) cancelReleaseShot(false);
        break;
      case 'h':
        if (state.features.heal && !state.hudEditing) ST.sim.healPlayer();
        break;
      case 't':
        if (state.lastShotReplay) {
          state.replayActive = !state.replayActive;
          state.replayTime = 0;
          if (state.features.insetAllowed) { state.showInset = true; ST.ui.updateInsetVisibility(); }
          ST.ui.syncReplayButton(true);
        }
        break;
      case 'p':
        if (!state.hudEditing) {
          state.targetRunning = !state.targetRunning;
          ST.ui.renderQuickControls();
        }
        break;
      case 'g':
        ST.nav.toggleSheet();
        break;
      case 'm':
        state.pcAimMode = state.pcAimMode === 'lock' ? 'drag' : 'lock';
        if (state.pcAimMode === 'drag') exitPointerLock();
        else requestPointerLockSafe();
        ST.ui.saveLayoutAndPrefs();
        ST.ui.updatePcHints();
        ST.ui.syncTopbarControls();
        ST.ui.updateHudStatus();
        break;
      case '[':
        if (state.stageIndex > 0) ST.app.loadStage(state.stageIndex - 1);
        break;
      case ']':
        if (state.stageIndex < ST.LESSONS.length - 1) ST.app.loadStage(state.stageIndex + 1);
        break;
      case 'Escape':
        clearAllPointers();
        exitPointerLock();
        if (state.modelsOpen) { ST.panel3d.close(); }
        else if (state.hudEditing) { ST.nav.toggleHudEditor(false); }
        else if (state.sheetOpen) { ST.nav.closeSheet(); }
        else { ST.ui.hideFeedback(); state.replayActive = false; ST.ui.syncReplayButton(false); }
        break;
    }
  });

  window.addEventListener('keyup', (ev) => {
    const k = keyName(ev);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) {
      kbKeys.delete(k);
      if (!isKeyboardMoving()) {
        kbVec.x = 0; kbVec.y = 0;
        el.joyKnob.style.transform = 'translate(0px, 0px)';
      }
    }
    const press = keyPresses.get(k);
    keyPresses.delete(k);
    if (press && (press.mode === 'hold' || (press.mode === 'mixed' && performance.now() - press.started >= 220))) {
      if (k === 'f') toggleScope(false);
      else if (state.player.lean === press.lean) {
        const other = keyPresses.get(k === 'q' ? 'e' : 'q');
        setLean(other && other.mode !== 'tap' ? other.lean : 0);
      }
    }
    if (k === ' ' && pcSpaceHeld) {
      pcSpaceHeld = false;
      if (state.releaseArmed && !pcMouseLeftHeld) releaseFire(false);
    }
  });

  function autoFireTick() {
    if (gameplayBlocked()) return;
    if (state.weapon !== 'AR' || state.arCooldown > 0 || state.swapTimer > 0) return;
    if (pcMouseLeftHeld || pcSpaceHeld) { ST.sim.attemptFireShot(); return; }
    for (const ptr of activePointers.values()) {
      if (ptr.role === 'arFire') { ST.sim.attemptFireShot(); return; }
    }
  }

  /* ---------- Optional phone gyroscope aiming ---------- */
  let gyroBound = false;

  async function toggleGyroCycle() {
    const order = ['off', 'scope', 'always'];
    const next = order[(order.indexOf(state.gyroMode) + 1) % order.length];
    if (next !== 'off') {
      const ok = await initGyroSensor();
      if (!ok) { state.gyroMode = 'off'; ST.ui.applyHudLayout(); ST.ui.renderQuickControls(); return; }
    }
    state.gyroMode = next; state.gyroBaseline = null;
    ST.ui.applyHudLayout(); ST.ui.renderQuickControls();
    if (state.sheetTab === 'settings' && state.sheetOpen) ST.ui.renderSheetContent();
  }

  async function initGyroSensor() {
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      ST.ui.showFeedback('warn', 'Gyroscope Unavailable', 'No motion sensor API detected (normal on PC desktop browsers). Mouse & touch aiming remain active.');
      return false;
    }
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          ST.ui.showFeedback('warn', 'Motion Permission Denied', 'Sensor access was denied.');
          return false;
        }
      }
    } catch {
      ST.ui.showFeedback('warn', 'Sensor Blocked', 'Browser blocked motion sensors. Mouse & touch aiming remain active.');
      return false;
    }
    if (!gyroBound) {
      gyroBound = true;
      let saw = false;
      window.addEventListener('deviceorientation', (ev) => {
        if (ev.beta === null || ev.gamma === null) return;
        saw = true;
        state.gyroLast = { alpha: ev.alpha || 0, beta: ev.beta, gamma: ev.gamma };
        if (gameplayBlocked() || state.gyroMode === 'off' || (state.gyroMode === 'scope' && !state.scoped)) {
          state.gyroBaseline = { ...state.gyroLast }; return;
        }
        if (!state.gyroBaseline) { state.gyroBaseline = { ...state.gyroLast }; return; }
        let dA = state.gyroLast.alpha - state.gyroBaseline.alpha;
        if (dA > 180) dA -= 360; if (dA < -180) dA += 360;
        const dG = state.gyroLast.gamma - state.gyroBaseline.gamma;
        state.gyroBaseline = { ...state.gyroLast };
        const sc = (state.scoped ? 0.008 : 0.015) * state.gyroSens;
        state.player.yaw = clamp(state.player.yaw + dA * sc, -1.15, 1.15);
        state.player.pitch = clamp(state.player.pitch + dG * sc, -0.42, 0.45);
      });
      setTimeout(() => {
        if (!saw && state.gyroMode !== 'off') {
          state.gyroMode = 'off';
          ST.ui.applyHudLayout(); ST.ui.renderQuickControls();
          ST.ui.showFeedback('warn', 'No Sensor Data', 'No gyroscope events arrived (expected on PC desktop).');
        }
      }, 900);
    }
    return true;
  }

  ST.input = {
    getMoveVector, isKeyboardMoving, clearAllPointers, exitPointerLock,
    pressFire, releaseFire, toggleScope, setLean, cancelReleaseShot,
    rotateAimByPixels, keyboardTick, autoFireTick, toggleGyroCycle
  };
})(typeof window !== 'undefined' ? window : globalThis);
