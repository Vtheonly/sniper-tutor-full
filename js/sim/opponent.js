/* ============================================================
   sim/opponent.js — simulated enemy reaction & exposure model
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const { segmentIntersectsAABB } = ST.math;

  function stepOpponent(dt) {
    const state = ST.state;
    const el = ST.el;

    if (!state.features.opponentFire) {
      el.pillExposure.classList.add('hidden-ctrl');
      el.pillHealth.classList.toggle('hidden-ctrl', !state.features.heal);
      return;
    }
    el.pillExposure.classList.remove('hidden-ctrl');
    el.pillHealth.classList.remove('hidden-ctrl');

    const enemy = state.targets.find(t => !t.eliminated && !t.knocked);
    if (!enemy) {
      state.opponent.exposureTimer = 0;
      state.opponent.alertText = 'CLEAR';
      ST.ui.updateHudStatus();
      return;
    }

    const basis = ST.sim.getCameraBasis();
    const enemyEye = { x: enemy.x, y: enemy.yBase + 1.55, z: enemy.z };
    const covered = ST.COVER_BOXES.some(box => segmentIntersectsAABB(enemyEye, basis.headPos, box));

    if (covered) {
      if (state.opponent.exposureTimer > 0.3 && state.stageIndex === 9) {
        state.challengeStats.exposures.push(state.opponent.exposureTimer);
      }
      state.opponent.exposureTimer = Math.max(0, state.opponent.exposureTimer - dt * 1.4);
      state.opponent.alertText = 'COVERED';
    } else {
      const bucket = `${Math.round(basis.headPos.x / 0.75)}_${state.player.crouched ? 'C' : 'S'}`;
      if (state.opponent.exposureTimer < 0.05 && state.opponent.lastPeekBucket === bucket) {
        state.opponent.repeatCount++;
      } else if (state.opponent.lastPeekBucket !== bucket && state.opponent.exposureTimer < 0.05) {
        state.opponent.repeatCount = 0;
        state.opponent.lastPeekBucket = bucket;
      }
      state.opponent.exposureTimer += dt * (state.opponent.repeatCount >= 1 ? 1.85 : 1.0);
      const lim = state.opponent.warnThreshold;
      if (state.opponent.exposureTimer < lim * 0.5) {
        state.opponent.alertText = state.opponent.repeatCount >= 1 ? 'PREDICTABLE PEEK!' : 'EXPOSED (Spotting)';
      } else if (state.opponent.exposureTimer < lim) {
        state.opponent.alertText = 'ENEMY AIMING!';
      } else {
        state.opponent.exposureTimer = 0;
        state.player.hp = Math.max(10, state.player.hp - 45);
        ST.ui.showFeedback('bad', 'Simulated Sniper Returned Fire!', state.opponent.repeatCount >= 1
          ? 'Re-peeking the exact same cover spot made you predictable. Relocate behind new cover and heal!'
          : 'You stayed exposed too long. Pre-aim behind cover, peek briefly, shoot, and duck back!');
      }
    }
    ST.ui.updateHudStatus();
  }

  ST.sim = ST.sim || {};
  ST.sim.stepOpponent = stepOpponent;
})(typeof window !== 'undefined' ? window : globalThis);