/* ============================================================
   ui/hud.js — HUD layout application, status readouts,
   procedural Web Audio gun/hit synthesizer, persistence
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp } = ST.math;
  const state = ST.state, el = ST.el;

  /* ---------- Lightweight procedural Web Audio synthesizer ---------- */
  let audioCtx = null, noiseBuf = null;
  function ensureAudio() {
    if (state.muted || typeof window === 'undefined') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AC();
        const len = Math.floor(audioCtx.sampleRate * 0.25);
        noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      } catch { return null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTone(freq, endFreq, dur, type = 'triangle', gainVal = 0.10, delay = 0) {
    const ac = ensureAudio();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t); osc.stop(t + dur + 0.01);
  }

  function playNoise(cutoff, dur, gainVal) {
    const ac = ensureAudio();
    if (!ac || !noiseBuf) return;
    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ac.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, t);
    const g = ac.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt).connect(g).connect(ac.destination);
    src.start(t); src.stop(t + dur + 0.01);
  }

  ST.audio = {
    unlock: ensureAudio,
    playShot(isSR, suppressed) {
      if (suppressed) {
        playNoise(isSR ? 1400 : 1900, isSR ? 0.09 : 0.06, isSR ? 0.14 : 0.09);
        playTone(isSR ? 220 : 280, 65, 0.08, 'sine', 0.12);
      } else {
        playNoise(isSR ? 3400 : 4200, isSR ? 0.18 : 0.09, isSR ? 0.24 : 0.14);
        playTone(isSR ? 160 : 240, 42, isSR ? 0.14 : 0.07, 'sawtooth', isSR ? 0.16 : 0.09);
      }
    },
    playBolt() {
      playTone(620, 420, 0.045, 'square', 0.04, 0.0);
      playTone(840, 980, 0.045, 'triangle', 0.05, 0.28);
    },
    playReloadStart() { playTone(380, 210, 0.06, 'triangle', 0.06); },
    playReloadDone()  { playTone(520, 780, 0.07, 'triangle', 0.08); },
    playSwap()        { playTone(300, 440, 0.05, 'sine', 0.05); },
    playDryFire()     { playTone(900, 500, 0.03, 'square', 0.05); },
    playHit(zone) {
      if (zone === 'HEAD') {
        playTone(1480, 1820, 0.09, 'sine', 0.11, 0);
        playTone(2150, 2400, 0.08, 'triangle', 0.08, 0.02);
      } else {
        playTone(680, 320, 0.06, 'triangle', 0.09);
      }
    }
  };

  /* ---------- Persistence ---------- */
  function saveLayoutAndPrefs() {
    ST.storage.safeSave(ST.STORAGE_KEY_LAYOUT, state.layout);
    ST.storage.safeSave(ST.STORAGE_KEY_PREFS, {
      scopeMode: state.scopeMode, fireMode: state.fireMode, leanMode: state.leanMode,
      peekOpensScope: state.peekOpensScope, camRotWhileAds: state.camRotWhileAds, camRotWhileLean: state.camRotWhileLean,
      scopeSens: state.scopeSens, cameraSens: state.cameraSens, adsSens: state.adsSens,
      gyroSens: state.gyroSens, activePreset: state.activePreset,
      muted: state.muted, pcAimMode: state.pcAimMode, phoneHudMode: state.phoneHudMode
    });
  }

  /* ---------- HUD Layout & Visibility ---------- */
  function applyHudLayout() {
    const rect = el.playSurface.getBoundingClientRect();
    const W = Math.max(300, rect.width), H = Math.max(200, rect.height);
    Object.entries(ST.CTRL_ELS).forEach(([id, node]) => {
      const cfg = state.layout[id];
      if (!cfg) return;
      const px = Math.max(id === 'joyMove' ? 76 : 44, Math.round(cfg.size));
      const half = px / 2;
      const x = clamp((cfg.xPct / 100) * W, half + 8, W - half - 8);
      const y = clamp((cfg.yPct / 100) * H, half + 40, H - half - 8);
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
      node.style.width = `${px}px`;
      node.style.height = `${px}px`;
      node.style.opacity = String(cfg.opacity);

      let enabled = true;
      if (!state.hudEditing) {
        if (id === 'btnCrouch' && !state.features.crouch) enabled = false;
        if ((id === 'btnPeekLeft' || id === 'btnPeekRight') && !state.features.peek) enabled = false;
        if (id === 'btnWeapon' && !state.features.weaponSwitch) enabled = false;
        if (id === 'btnHeal' && !state.features.heal) enabled = false;
        if (id === 'btnReload' && state.features.reload === false) enabled = false;
      }
      node.classList.toggle('hidden-ctrl', !(cfg.visible && enabled));
      node.classList.toggle('editing-selected', state.hudEditing && state.selectedCtrlId === id);
    });

    el.hudLayer.classList.remove('phone-hud-dim', 'phone-hud-off');
    if (!state.hudEditing) {
      if (state.phoneHudMode === 'dim') el.hudLayer.classList.add('phone-hud-dim');
      else if (state.phoneHudMode === 'off') el.hudLayer.classList.add('phone-hud-off');
    }

    el.btnCancelRelease.classList.toggle('hidden-ctrl', !state.releaseArmed || state.hudEditing);
    el.btnRecenterGyro.classList.toggle('hidden-ctrl', state.gyroMode === 'off' || state.hudEditing);
  }

  function selectEditorControl(id) {
    state.selectedCtrlId = id;
    const cfg = state.layout[id];
    const base = ST.PRESET_LAYOUTS.twoThumb[id].size;
    el.edSize.value = (cfg.size / base).toFixed(2);
    el.edOpacity.value = cfg.opacity.toFixed(2);
    el.edSelectedLabel.textContent = ST.BUTTON_ROLES[id] || id;
    el.edToggleLeftFire.textContent = `Left Fire: ${state.layout.btnFireLeft.visible ? 'On' : 'Off'}`;
    applyHudLayout();
  }

  function updateHudStatus() {
    const w = state.weapon;
    const curAmmo = state.ammo[w];
    const maxAmmo = state.maxAmmo[w];

    el.txtWeapon.textContent = w === 'SR' ? `Bolt Rifle (${state.scopeMag}x)` : 'Auto AR (4x)';
    el.txtAmmo.textContent = `${curAmmo}/${maxAmmo}`;
    el.txtAmmo.className = 'pill-ammo' + (curAmmo === 0 ? ' empty' : (curAmmo <= (w === 'SR' ? 1 : 6) ? ' low' : ''));

    let tag = state.releaseArmed ? 'ARMED' : (w === 'SR' ? state.fireMode.toUpperCase() : 'AUTO');
    let tagColor = state.releaseArmed ? 'var(--good)' : 'var(--accent)';
    if (state.reloadTimer > 0) {
      tag = `RELOAD ${state.reloadTimer.toFixed(1)}s`;
      tagColor = 'var(--info)';
      const pct = clamp(1 - state.reloadTimer / Math.max(0.1, state.reloadDuration), 0, 1) * 100;
      el.gunProgressWrap.classList.remove('hidden-ctrl');
      el.gunProgressFill.style.width = `${pct.toFixed(1)}%`;
      el.gunProgressFill.style.background = 'var(--info)';
    } else if (w === 'SR' && state.boltCooldown > 0) {
      tag = 'BOLT';
      tagColor = 'var(--warn)';
      const pct = clamp(1 - state.boltCooldown / ST.SIM_PHYSICS.srBoltCycle, 0, 1) * 100;
      el.gunProgressWrap.classList.remove('hidden-ctrl');
      el.gunProgressFill.style.width = `${pct.toFixed(1)}%`;
      el.gunProgressFill.style.background = 'var(--accent)';
    } else {
      el.gunProgressWrap.classList.add('hidden-ctrl');
    }
    el.txtModeTag.textContent = tag;
    el.txtModeTag.style.color = tagColor;

    // PC Mouse Lock status pill
    if (el.pillPcAim && el.txtPcAim) {
      el.pillPcAim.classList.toggle('locked', state.pointerLocked);
      if (state.pointerLocked) {
        el.txtPcAim.textContent = '🖥️ Mouse Aim LOCKED · LMB Fire · RMB Scope · Esc Cursor';
      } else if (state.pcAimMode === 'lock') {
        el.txtPcAim.textContent = '🖥️ Click open range for Mouse Aim (Esc unlocks cursor)';
      } else {
        el.txtPcAim.textContent = '🖥️ Drag Aim Mode · Click Phone HUD or drag range (M: Lock)';
      }
    }

    el.btnFireRight.classList.toggle('armed', state.releaseArmed);
    el.btnFireLeft.classList.toggle('armed', state.releaseArmed);
    el.btnScope.classList.toggle('is-active', state.scoped);
    el.lblScope.textContent = state.scoped ? `${state.scopeMag}x ON` : 'SCOPE';
    el.btnCrouch.classList.toggle('is-active', state.player.crouched);
    el.btnReload.classList.toggle('is-reloading', state.reloadTimer > 0);
    el.lblReload.textContent = state.reloadTimer > 0 ? `${state.reloadTimer.toFixed(1)}s` : 'RELOAD';
    el.btnPeekLeft.classList.toggle('is-active', state.player.lean === -1);
    el.btnPeekRight.classList.toggle('is-active', state.player.lean === 1);
    el.lblWeapon.textContent = w === 'SR' ? 'SR → AR' : 'AR → SR';

    el.hpFill.style.width = `${state.player.hp}%`;
    el.hpFill.style.background = state.player.hp > 55
      ? 'linear-gradient(180deg,#55dd9d,#2fae74)'
      : (state.player.hp > 25 ? 'linear-gradient(180deg,#f0a95c,#d0762e)' : 'linear-gradient(180deg,#ef6e6a,#c93b38)');
    el.txtHp.textContent = String(Math.round(state.player.hp));
    el.txtExposure.textContent = state.opponent.alertText;
    el.txtExposure.style.color = (state.opponent.alertText === 'COVERED' || state.opponent.alertText === 'CLEAR')
      ? 'var(--good)'
      : (state.opponent.alertText === 'ENEMY AIMING!' || state.opponent.alertText === 'PREDICTABLE PEEK!' ? 'var(--bad)' : 'var(--warn)');
  }

  function updatePcHints() {
    if (!el.pcKeyStrip) return;
    const f = state.features;
    const items = [
      ['Mouse', 'Aim'],
      ['LMB / Space', state.fireMode === 'release' ? 'Hold→Release' : 'Fire'],
      ['RMB / F', 'Scope'],
      ['WASD', 'Move'],
      ['R', 'Reload']
    ];
    if (f.crouch) items.push(['C', 'Crouch']);
    if (f.peek) items.push(['Q / E', 'Peek']);
    if (f.weaponSwitch) items.push(['V', 'SR↔AR']);
    if (f.heal) items.push(['H', 'Heal']);
    if (state.lastShotReplay) items.push(['T', 'Replay']);
    el.pcKeyStrip.innerHTML = `<span class="pc-tag">🖥️ PC Controls:</span>` +
      items.map(([k, lbl]) => `<span class="kchip"><kbd>${k}</kbd>${lbl}</span>`).join('');
  }

  function syncTopbarControls() {
    if (el.btnAimMode) {
      el.btnAimMode.textContent = state.pcAimMode === 'lock' ? 'Mouse: Lock' : 'Mouse: Drag';
      el.btnAimMode.classList.toggle('active', state.pcAimMode === 'lock');
    }
    if (el.btnPhoneHud) {
      const lbl = state.phoneHudMode === 'on' ? 'Phone HUD: On' : (state.phoneHudMode === 'dim' ? 'Phone HUD: Dim' : 'Phone HUD: Off');
      el.btnPhoneHud.textContent = lbl;
      el.btnPhoneHud.classList.toggle('active', state.phoneHudMode !== 'off');
    }
    if (el.btnMute) {
      el.btnMute.textContent = state.muted ? '🔇' : '🔊';
      el.btnMute.classList.toggle('active', !state.muted);
    }
  }

  function updateInsetVisibility() {
    el.insetPanel.classList.toggle('visible', state.showInset && state.features.insetAllowed);
    el.tabSide.classList.toggle('active', state.insetMode === 'side');
    el.tabTop.classList.toggle('active', state.insetMode === 'top');
  }

  ST.ui = ST.ui || {};
  ST.ui.saveLayoutAndPrefs = saveLayoutAndPrefs;
  ST.ui.applyHudLayout = applyHudLayout;
  ST.ui.selectEditorControl = selectEditorControl;
  ST.ui.updateHudStatus = updateHudStatus;
  ST.ui.updatePcHints = updatePcHints;
  ST.ui.syncTopbarControls = syncTopbarControls;
  ST.ui.updateInsetVisibility = updateInsetVisibility;
})(typeof window !== 'undefined' ? window : globalThis);
