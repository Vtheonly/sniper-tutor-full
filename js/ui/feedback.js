/* ============================================================
   ui/feedback.js — shot diagnosis, pedagogical messages, replay UI
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  const GLYPHS = { good: '✓', warn: '!', bad: '✕' };

  function showFeedback(kind, title, body, allowReplay = false) {
    el.feedbackBanner.className = `visible ${kind}`;
    el.fbTitle.className = `fb-title ${kind}`;
    el.fbTitle.textContent = title;
    el.fbBody.textContent = body;
    el.fbGlyph.textContent = GLYPHS[kind] || '';
    syncReplayButton(allowReplay);
  }

  function hideFeedback() { el.feedbackBanner.className = ''; }

  function syncReplayButton(allowReplay = false) {
    el.btnReplay.textContent = state.replayActive ? 'Stop (T)' : 'Replay (T)';
    el.btnReplay.style.display = (allowReplay && state.lastShotReplay) ? 'inline-flex' : 'none';
  }

  function finalizeShotOutcome(proj, outcome) {
    const trk = proj.targetTrack;
    let targetAtClosest = null, closestPt = outcome.point, bestDist = Infinity;
    if (trk.length) {
      for (const b of proj.trajectory) {
        const snap = trk.reduce((best, s) => Math.abs(s.t - b.t) < Math.abs(best.t - b.t) ? s : best, trk[0]);
        const d = Math.hypot(b.x - snap.x, b.z - snap.z);
        if (d < bestDist) { bestDist = d; targetAtClosest = snap; closestPt = b; }
      }
    }

    state.lastShotReplay = {
      duration: proj.age,
      muzzlePos: proj.muzzleStart,
      aimDir: proj.aimDirStart,
      trajectory: proj.trajectory,
      targetTrack: trk,
      targetAtFire: trk[0] || null,
      targetAtClosest: targetAtClosest || trk[trk.length - 1] || null,
      closestPoint: closestPt,
      outcome
    };
    state.replayTime = 0;

    if (outcome.coverBlocked) {
      showFeedback('bad', 'Blocked by Cover',
        `Your shot hit the ${outcome.boxName}. In TPP your camera can see past cover while your rifle barrel stays behind it—step out, stand, or lean farther.`);
      return;
    }

    if (outcome.hit) {
      const t = outcome.target;
      let msg = `${outcome.zone} HIT (-${outcome.damage} HP).`;
      if (t.eliminated) msg = `${outcome.zone === 'HEAD' ? '✓ HEADSHOT ELIMINATION!' : '✓ TARGET ELIMINATED!'} (${outcome.damage} dmg)`;
      else if (t.knocked) msg = `✓ SQUAD KNOCK! Crawling toward cover—push safely or finish before teammate revives.`;
      else if (outcome.zone === 'HEAD' && t.helmet >= 3) msg = `✓ HEADSHOT on Lv.3 Helmet (-82 HP)! Target survived on ${t.hp} HP—press V (SR→AR) to finish!`;
      else msg = `✓ ${outcome.zone} HIT (-${outcome.damage} HP, ${t.hp} HP left). Swap SR→AR for a fast follow-up!`;

      if (state.stageIndex === 1 && proj.preScopeErr !== null && proj.preScopeErr !== undefined) {
        msg += ` Pre-scope offset was ${proj.preScopeErr.toFixed(1)}°.`;
      }
      showFeedback(t.eliminated || t.knocked ? 'good' : 'warn', outcome.zone === 'HEAD' ? 'Headshot Hit' : 'Target Hit', msg, true);
      return;
    }

    // Causal miss diagnosis strictly from simulation state
    const reasons = [];
    if (!proj.wasScoped && proj.isSR) reasons.push('Fired unscoped (hipfire adds scatter—open Scope/ADS for sniper accuracy)');
    if (proj.wasMoving && proj.isSR) reasons.push('Walking while firing caused slight scope sway');

    if (targetAtClosest && closestPt) {
      const basis = ST.sim.getCameraBasis();
      // Camera-relative lateral offset: +sideDist is screen-right, -sideDist is screen-left
      const sideDist = (closestPt.x - targetAtClosest.x) * basis.right.x + (closestPt.z - targetAtClosest.z) * basis.right.z;
      const targetCenterY = targetAtClosest.y + 1.15;
      const dy = closestPt.y - targetCenterY;
      const targetMovedX = trk[0] ? (targetAtClosest.x - trk[0].x) : 0;

      if (Math.abs(targetMovedX) > 0.35 && Math.abs(closestPt.x - trk[0].x) < 0.65) {
        reasons.push(`Target moved ${Math.abs(targetMovedX).toFixed(1)}m during the ${proj.age.toFixed(2)}s flight—lead further ahead`);
      } else if (Math.abs(sideDist) > 0.28) {
        reasons.push(`Aim passed ${Math.abs(sideDist).toFixed(1)}m ${sideDist < 0 ? 'left' : 'right'} of target`);
      }
      if (dy < -0.35) {
        reasons.push(`Bullet dropped ${Math.abs(dy).toFixed(1)}m low at ${Math.round(targetAtClosest.z)}m—aim higher`);
      } else if (dy > 0.65) {
        reasons.push(`Shot passed ${dy.toFixed(1)}m high above target`);
      }
    }

    if (!reasons.length) reasons.push('Round missed wide of the target silhouette.');
    showFeedback('bad', 'Shot Missed', reasons.join('. ') + '.', true);
  }

  function showChallengeDiagnostic() {
    const c = state.challengeStats;
    const avgErr = c.preScopeOffsets.length
      ? (c.preScopeOffsets.reduce((a, b) => a + b, 0) / c.preScopeOffsets.length).toFixed(1) : 'N/A';
    const avgExp = c.exposures.length
      ? (c.exposures.reduce((a, b) => a + b, 0) / c.exposures.length).toFixed(1) : '0.0';
    const remaining = state.targets.filter(t => !t.eliminated).length;
    const notes = [];
    if (avgErr !== 'N/A' && Number(avgErr) > 10) notes.push(`Pre-scope crosshair offset averaged ${avgErr}°—align normal crosshair closer before ADS.`);
    else if (avgErr !== 'N/A') notes.push(`Great pre-scope alignment (${avgErr}° avg)!`);
    if (c.coverBlockedShots > 0) notes.push(`${c.coverBlockedShots} shot(s) hit cover due to TPP barrel clearance—lean/step clear before shooting.`);
    if (Number(avgExp) > 1.8) notes.push(`Average peek exposure was ${avgExp}s—try ducking back sooner after firing.`);
    if (!notes.length) notes.push('Solid disciplined peeks, clean pre-aiming, and accurate range compensation!');
    showFeedback(remaining === 0 ? 'good' : 'warn', `Drill Summary (${4 - remaining}/4 Cleared · ${c.hits}/${c.shots} SR Hits)`, notes.join(' '));
  }

  ST.ui = ST.ui || {};
  ST.ui.showFeedback = showFeedback;
  ST.ui.hideFeedback = hideFeedback;
  ST.ui.syncReplayButton = syncReplayButton;
  ST.ui.finalizeShotOutcome = finalizeShotOutcome;
  ST.ui.showChallengeDiagnostic = showChallengeDiagnostic;
})(typeof window !== 'undefined' ? window : globalThis);