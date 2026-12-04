/* ============================================================
   ui/nav.js — top bar navigation, sheet toggles, editor bindings,
   PC aim/HUD toggles, stage stepper dots
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function blurOnMouse(btn, fn) {
    btn.addEventListener('click', (ev) => {
      if (ev.detail > 0) btn.blur();
      fn(ev);
    });
  }

  function renderStageStepper() {
    el.stageStepper.innerHTML = '';
    ST.LESSONS.forEach((lesson, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'stage-step';
      if (idx < state.stageIndex) b.classList.add('done');
      if (idx === state.stageIndex) b.classList.add('current');
      b.title = `${lesson.id} — ${lesson.title}`;
      b.setAttribute('aria-label', `Go to stage ${idx + 1}: ${lesson.title}`);
      const dot = document.createElement('span');
      dot.className = 'dot';
      b.appendChild(dot);
      blurOnMouse(b, () => ST.app.loadStage(idx));
      el.stageStepper.appendChild(b);
    });
  }

  function openSheet() {
    if (ST.panel3d) ST.panel3d.close();
    toggleHudEditor(false);
    ST.input.clearAllPointers();
    ST.input.exitPointerLock();
    state.sheetOpen = true;
    el.sideSheet.classList.add('open');
    el.btnSheet.classList.add('active');
    ST.ui.hideFeedback();
    ST.ui.renderSheetContent();
    setTimeout(ST.app.handleResize, 20);
  }
  function closeSheet() {
    if (el.sideSheet.contains(document.activeElement)) document.activeElement.blur();
    state.sheetOpen = false;
    el.sideSheet.classList.remove('open');
    el.btnSheet.classList.remove('active');
    setTimeout(ST.app.handleResize, 20);
  }
  function toggleSheet() { state.sheetOpen ? closeSheet() : openSheet(); }

  function toggleHudEditor(force) {
    const want = force === undefined ? !state.hudEditing : !!force;
    if (want) {
      if (ST.panel3d) ST.panel3d.close();
      closeSheet();
    }
    if (want) { ST.input.clearAllPointers(); ST.input.exitPointerLock(); }
    if (!want && el.editorToolbar.contains(document.activeElement)) document.activeElement.blur();
    state.hudEditing = want;
    el.editorToolbar.classList.toggle('visible', state.hudEditing);
    el.btnHudEdit.classList.toggle('active', state.hudEditing);
    if (state.hudEditing) ST.ui.selectEditorControl(state.selectedCtrlId || 'btnFireRight');
    ST.ui.applyHudLayout();
  }

  function initNavBindings() {
    blurOnMouse(el.btnPrev, () => ST.app.loadStage(state.stageIndex - 1));
    blurOnMouse(el.btnNext, () => ST.app.loadStage(state.stageIndex + 1));
    blurOnMouse(el.btnRetry, () => ST.app.loadStage(state.stageIndex));
    blurOnMouse(el.btnReset, () => {
      state.challengeStats = { shots: 0, hits: 0, headshots: 0, preScopeOffsets: [], exposures: [], coverBlockedShots: 0 };
      ST.app.loadStage(0);
      ST.ui.showFeedback('good', 'Lessons Reset', 'Returned to Stage 1 while preserving your custom Phone HUD layout.');
    });

    if (el.btnAimMode) {
      blurOnMouse(el.btnAimMode, () => {
        state.pcAimMode = state.pcAimMode === 'lock' ? 'drag' : 'lock';
        if (state.pcAimMode === 'drag') ST.input.exitPointerLock();
        ST.ui.saveLayoutAndPrefs();
        ST.ui.updatePcHints();
        ST.ui.syncTopbarControls();
        ST.ui.updateHudStatus();
      });
    }
    if (el.btnPhoneHud) {
      blurOnMouse(el.btnPhoneHud, () => {
        const order = ['on', 'dim', 'off'];
        state.phoneHudMode = order[(order.indexOf(state.phoneHudMode) + 1) % order.length];
        ST.ui.saveLayoutAndPrefs();
        ST.ui.applyHudLayout();
        ST.ui.updatePcHints();
        ST.ui.syncTopbarControls();
        ST.ui.updateHudStatus();
      });
    }
    if (el.btnMute) {
      blurOnMouse(el.btnMute, () => {
        state.muted = !state.muted;
        ST.ui.saveLayoutAndPrefs();
        ST.ui.updatePcHints();
        ST.ui.syncTopbarControls();
        ST.ui.updateHudStatus();
      });
    }

    blurOnMouse(el.btnSheet, toggleSheet);
    blurOnMouse(el.btnCloseSheet, closeSheet);
    blurOnMouse(el.sheetTabLesson, () => {
      state.sheetTab = 'lesson';
      el.sheetTabLesson.classList.add('active'); el.sheetTabSettings.classList.remove('active');
      ST.ui.renderSheetContent();
    });
    blurOnMouse(el.sheetTabSettings, () => {
      state.sheetTab = 'settings';
      el.sheetTabSettings.classList.add('active'); el.sheetTabLesson.classList.remove('active');
      ST.ui.renderSheetContent();
    });

    blurOnMouse(el.btnHudEdit, () => toggleHudEditor());
    blurOnMouse(el.edDone, () => {
      toggleHudEditor(false);
      ST.ui.saveLayoutAndPrefs(); ST.ui.applyHudLayout();
      ST.ui.showFeedback('good', 'Phone Layout Saved', 'Saved locally for phone layout practice & testing.');
    });
    blurOnMouse(el.edPreset2, () => {
      state.activePreset = 'twoThumb';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.twoThumb));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl(state.selectedCtrlId);
    });
    blurOnMouse(el.edPreset3, () => {
      state.activePreset = 'threeFinger';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.threeFinger));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireLeft');
    });
    blurOnMouse(el.edRestore, () => {
      state.activePreset = 'twoThumb';
      state.layout = JSON.parse(JSON.stringify(ST.PRESET_LAYOUTS.twoThumb));
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireRight');
    });
    blurOnMouse(el.edToggleLeftFire, () => {
      state.layout.btnFireLeft.visible = !state.layout.btnFireLeft.visible;
      ST.ui.saveLayoutAndPrefs(); ST.ui.selectEditorControl('btnFireLeft');
    });
    el.edSize.addEventListener('input', () => {
      const base = ST.PRESET_LAYOUTS.twoThumb[state.selectedCtrlId].size;
      state.layout[state.selectedCtrlId].size = Math.round(base * Number(el.edSize.value));
      ST.ui.saveLayoutAndPrefs(); ST.ui.applyHudLayout();
    });
    el.edOpacity.addEventListener('input', () => {
      state.layout[state.selectedCtrlId].opacity = Number(el.edOpacity.value);
      ST.ui.saveLayoutAndPrefs(); ST.ui.applyHudLayout();
    });

    blurOnMouse(el.btnReplay, () => {
      if (!state.lastShotReplay) return;
      state.replayActive = !state.replayActive;
      state.replayTime = 0;
      if (state.features.insetAllowed) { state.showInset = true; ST.ui.updateInsetVisibility(); }
      ST.ui.syncReplayButton(true);
    });
    blurOnMouse(el.btnDismissFb, () => {
      ST.ui.hideFeedback();
      state.replayActive = false;
      ST.ui.syncReplayButton(false);
    });
    blurOnMouse(el.tabSide, () => { state.insetMode = 'side'; ST.ui.updateInsetVisibility(); });
    blurOnMouse(el.tabTop, () => { state.insetMode = 'top'; ST.ui.updateInsetVisibility(); });
    blurOnMouse(el.btnCloseInset, () => { state.showInset = false; ST.ui.updateInsetVisibility(); });
    blurOnMouse(el.btnPortraitFallback, () => {
      state.portraitBypassed = true;
      el.portraitGuard.classList.remove('visible');
    });
  }

  ST.nav = { renderStageStepper, openSheet, closeSheet, toggleSheet, toggleHudEditor, initNavBindings };
})(typeof window !== 'undefined' ? window : globalThis);
