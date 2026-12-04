/* ============================================================
   sim/player.js — player movement, crouch/lean, smooth ADS,
   recoil recovery, bolt follow-through, reload & weapon swap
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { clamp, lerp } = ST.math;
  const P = ST.SIM_PHYSICS;

  function startReload(isAuto = false) {
    const s = ST.state;
    const w = s.weapon;
    if (s.reloadTimer > 0) return;
    if (s.ammo[w] >= s.maxAmmo[w]) return;
    s.scoped = false;
    s.releaseArmed = false;
    s.releaseUnscopeTimer = 0;
    s.followThroughTimer = 0;
    s.boltCooldown = 0;
    s.reloadDuration = w === 'SR' ? P.srReloadTime : P.arReloadTime;
    s.reloadTimer = s.reloadDuration;
    ST.audio.playReloadStart();
    if (!isAuto) {
      ST.ui.showFeedback('good', 'Reloading', `Inserting fresh ${w === 'SR' ? '5-round sniper' : '30-round AR'} magazine...`);
    }
    ST.ui.applyHudLayout();
    ST.ui.updateHudStatus();
  }

  function switchWeapon() {
    const s = ST.state;
    if (!s.features.weaponSwitch && !s.hudEditing) return;
    if (s.releaseArmed) ST.input.cancelReleaseShot(true);
    s.reloadTimer = 0;
    s.reloadDuration = 0;
    s.followThroughTimer = 0;
    s.boltCooldown = 0;
    s.releaseUnscopeTimer = 0;
    s.weapon = s.weapon === 'SR' ? 'AR' : 'SR';
    if (s.weapon === 'AR' && s.scopeMag === 8) s.scopeMag = 4;
    s.scoped = false;
    s.swapTimer = P.swapTime;
    ST.audio.playSwap();
    ST.ui.updateHudStatus();
    ST.ui.updatePcHints();
  }

  function healPlayer() {
    const s = ST.state;
    if (!s.features.heal && !s.hudEditing) return;
    if (s.player.hp < 100 && s.player.healTimer <= 0) {
      s.player.healTimer = 1.4;
      ST.ui.showFeedback('good', 'Healing Behind Cover', 'Restoring HP to 100 before re-challenging...');
    }
  }

  function stepPlayer(dt) {
    const state = ST.state;
    const player = state.player;

    if (player.healTimer > 0) {
      player.healTimer -= dt;
      if (player.healTimer <= 0) {
        player.healTimer = 0; player.hp = 100;
        ST.ui.updateHudStatus();
        ST.ui.showFeedback('good', 'Healed to 100 HP', 'Health restored—ready to peek from a fresh cover angle.');
      }
    }

    if (state.swapTimer > 0) state.swapTimer = Math.max(0, state.swapTimer - dt);

    if (state.followThroughTimer > 0) {
      state.followThroughTimer -= dt;
      if (state.followThroughTimer <= 0) {
        state.followThroughTimer = 0;
        if (state.weapon === 'SR' && state.ammo.SR === 0 && state.reloadTimer <= 0) {
          startReload(true);
        } else if (state.weapon === 'SR' && state.boltCooldown > 0 && !state.boltSoundPlayed) {
          state.boltSoundPlayed = true;
          ST.audio.playBolt();
        }
      }
    }

    if (state.boltCooldown > 0) {
      state.boltCooldown = Math.max(0, state.boltCooldown - dt);
    }
    if (state.arCooldown > 0) {
      state.arCooldown = Math.max(0, state.arCooldown - dt);
    }

    if (state.releaseUnscopeTimer > 0) {
      state.releaseUnscopeTimer -= dt;
      if (state.releaseUnscopeTimer <= 0) {
        state.releaseUnscopeTimer = 0;
        if (!state.releaseArmed && state.fireMode === 'release') {
          state.scoped = false;
          ST.ui.updateHudStatus();
        }
      }
    }

    if (state.reloadTimer > 0) {
      state.reloadTimer -= dt;
      if (state.reloadTimer <= 0) {
        state.reloadTimer = 0;
        state.reloadDuration = 0;
        state.ammo[state.weapon] = state.maxAmmo[state.weapon];
        ST.audio.playReloadDone();
        ST.ui.updateHudStatus();
      }
    }

    // Smooth ADS scope interpolation
    const adsTarget = (state.scoped && state.reloadTimer <= 0 && state.swapTimer <= 0) ? 1 : 0;
    const adsRate = state.weapon === 'SR' ? P.srAdsSpeed : P.arAdsSpeed;
    state.scopeLerp = lerp(state.scopeLerp, adsTarget, 1 - Math.exp(-adsRate * 1.45 * dt));
    if (Math.abs(state.scopeLerp - adsTarget) < 0.004) state.scopeLerp = adsTarget;

    // Recoil spring recovery
    state.recoil.pitchOffset *= Math.exp(-dt * 11);
    state.recoil.yawOffset *= Math.exp(-dt * 11);
    if (Math.abs(state.recoil.pitchOffset) < 1e-5) state.recoil.pitchOffset = 0;
    if (Math.abs(state.recoil.yawOffset) < 1e-5) state.recoil.yawOffset = 0;
    state.recoil.visualKick = Math.max(0, state.recoil.visualKick - dt * 6.5);
    if (state.arCooldown <= 0) {
      state.recoil.bloom = Math.max(0, state.recoil.bloom - dt * 2.5);
    }

    player.crouchLerp = lerp(player.crouchLerp, player.crouched ? 1 : 0, Math.min(1, dt * 12));
    player.leanLerp = lerp(player.leanLerp, player.lean, Math.min(1, dt * 14));

    const moveSpd = (player.crouched ? 2.4 : 4.2) * (state.scopeLerp > 0.4 ? 0.55 : 1.0);
    const mv = ST.input.getMoveVector();
    const mag = Math.hypot(mv.x, mv.y);
    if (mag > 1) { mv.x /= mag; mv.y /= mag; }
    player.movingSpeed = Math.min(1, mag) * moveSpd;
    if (mag > 0.05) {
      player.swayPhase += dt * 9;
      const y = player.yaw, fx = Math.sin(y), fz = Math.cos(y), rx = -Math.cos(y), rz = Math.sin(y);
      player.x = clamp(player.x + (rx * mv.x + fx * mv.y) * moveSpd * dt, -5.2, 5.2);
      player.z = clamp(player.z + (rz * mv.x + fz * mv.y) * moveSpd * dt, -2.6, 1.55);
    }

    // Mirror keyboard movement onto the simulated phone joystick knob
    if (ST.input.isKeyboardMoving && ST.input.isKeyboardMoving()) {
      const k = ST.el.joyKnob;
      if (k) {
        const len = Math.hypot(mv.x, mv.y) || 1;
        const nx = mv.x / Math.max(1, len), ny = mv.y / Math.max(1, len);
        k.style.transform = `translate(${(nx * 20).toFixed(1)}px, ${(-ny * 20).toFixed(1)}px)`;
      }
    }
  }

  ST.sim = ST.sim || {};
  ST.sim.startReload = startReload;
  ST.sim.switchWeapon = switchWeapon;
  ST.sim.healPlayer = healPlayer;
  ST.sim.stepPlayer = stepPlayer;
})(typeof window !== 'undefined' ? window : globalThis);