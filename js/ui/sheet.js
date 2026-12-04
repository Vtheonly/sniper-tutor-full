/* ============================================================
   ui/sheet.js — side sheet: Phone lesson guide, PUBG Mobile
   phone settings, math blocks
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function renderSheetContent() {
    if (state.sheetTab === 'lesson') {
      const lesson = ST.LESSONS[state.stageIndex];
      el.sheetBody.innerHTML = lesson.guideHtml() + `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-sim">Accuracy &amp; Disclaimer</span></div>
          <p>You are operating this simulator with a <strong>PC mouse &amp; keyboard</strong>, while every lesson teaches <strong>PUBG Mobile phone gameplay</strong>. Physics &amp; armor numbers are illustrative educational models—not PUBG Mobile's exact engine.</p>
        </div>`;
      renderMathBlocks();
    } else {
      el.sheetBody.innerHTML = `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-sim">Phone Practice Model Only</span></div>
          <h3>Applying These Settings on Your Phone</h3>
          <p>This website cannot access your account or modify PUBG Mobile on your phone. Test how each behavior works here on PC, then apply your chosen settings manually inside <strong>PUBG Mobile's Settings</strong> on your phone.</p>
          <table class="role-table">
            <thead><tr><th>Phone Input</th><th>Suggested Role (Starting Layout)</th></tr></thead>
            <tbody>
              <tr><td>Left thumb</td><td>Movement (walk, strafe, step in/out of cover)</td></tr>
              <tr><td>Right thumb</td><td>Camera sweep, aim correction &amp; crouch/scope</td></tr>
              <tr><td>Optional left index</td><td>Separate Fire button (3-finger claw layout)</td></tr>
              <tr><td>Nearby accessible</td><td>Scope, Crouch, Peek Left/Right, Reload, Weapon Switch</td></tr>
            </tbody>
          </table>
          <p class="sheet-note">These are beginner-friendly phone starting points—not mandatory pro layouts.</p>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">1</span>Bolt-Action Rifle Firing Mode (${state.fireMode.toUpperCase()})</h4>
          <p><strong>Tap vs. Release:</strong> Tap shoots immediately; Release holds to open scope and shoots when you lift your thumb/finger.</p>
          <p><strong>Phone advice:</strong> Start on <strong>Tap</strong> for calm, deliberate shots; try <strong>Release</strong> later if practicing quickscoping. Switching weapons cancels Release.</p>
          <div class="seg">
            <button class="mini-btn ${state.fireMode === 'tap' ? 'accent' : ''}" type="button" data-opt="fireMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.fireMode === 'release' ? 'accent' : ''}" type="button" data-opt="fireMode" data-val="release">Release</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">2</span>Scope Mode (${state.scopeMode.toUpperCase()})</h4>
          <p><strong>Tap / Hold / Mixed:</strong> Tap toggles scope on/off; Hold stays scoped only while pressed; Mixed taps to toggle and holds to temporarily scope.</p>
          <p><strong>Phone consequence:</strong> Hold feels fast with 3+ claw fingers, whereas Tap prevents thumb strain on 2-thumb phone layouts.</p>
          <div class="seg">
            <button class="mini-btn ${state.scopeMode === 'tap' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.scopeMode === 'hold' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="hold">Hold</button>
            <button class="mini-btn ${state.scopeMode === 'mixed' ? 'accent' : ''}" type="button" data-opt="scopeMode" data-val="mixed">Mixed</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">3</span>Peek Controls &amp; Lean Mode (${state.leanMode.toUpperCase()})</h4>
          <p><strong>Peek &amp; Fire</strong> enables left/right lean buttons on your phone. <strong>Tap</strong> stays leaned while lining up shots; <strong>Hold</strong> auto-unleans when released so you return to cover faster.</p>
          <div class="seg">
            <button class="mini-btn ${state.leanMode === 'tap' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="tap">Tap</button>
            <button class="mini-btn ${state.leanMode === 'hold' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="hold">Hold</button>
            <button class="mini-btn ${state.leanMode === 'mixed' ? 'accent' : ''}" type="button" data-opt="leanMode" data-val="mixed">Mixed</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">4</span>Peek &amp; Open Scope (${state.peekOpensScope ? 'ENABLED' : 'DISABLED'})</h4>
          <p>Automatically opens your scope whenever you tap Lean on your phone. Convenient for quick 2-thumb peeks, though keeping it disabled lets you lean and check angles in TPP without zooming in.</p>
          <div class="seg">
            <button class="mini-btn ${state.peekOpensScope ? 'accent' : ''}" type="button" data-toggle="peekOpensScope">Toggle: ${state.peekOpensScope ? 'Enabled' : 'Disabled'}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">5</span>Phone Camera Rotation While ADS / Leaning</h4>
          <p>When enabled on a phone touchscreen, sliding your finger on the Scope or Lean button turns the camera. Disabling prevents accidental micro-jerks when pressing Scope or Lean with claw fingers. (You can test this directly by dragging the simulated Phone HUD buttons in Cursor/Drag mode.)</p>
          <div class="seg">
            <button class="mini-btn ${state.camRotWhileAds ? 'accent' : ''}" type="button" data-toggle="camRotWhileAds">ADS Rot: ${state.camRotWhileAds ? 'On' : 'Off'}</button>
            <button class="mini-btn ${state.camRotWhileLean ? 'accent' : ''}" type="button" data-toggle="camRotWhileLean">Lean Rot: ${state.camRotWhileLean ? 'On' : 'Off'}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">6</span>Phone Gyroscope (${state.gyroMode.toUpperCase()})</h4>
          <p><strong>Off / Scope On / Always On:</strong> On a phone, <em>Scope On</em> lets you tilt your phone slightly for micro-adjustments only while scoped. (Unavailable on PC desktop browsers—touch/mouse aiming works 100%.)</p>
          <div class="seg">
            <button class="mini-btn ${state.gyroMode !== 'off' ? 'accent' : ''}" type="button" data-action="cycleGyro">Gyro: ${state.gyroMode.toUpperCase()}</button>
          </div>
        </div>

        <div class="setting-card">
          <h4><span class="sc-num">7</span>Scope Sensitivity (${Math.round(state.scopeSens * 100)}%)</h4>
          <p>Lower values give steady precision at long range; higher values track closer running targets faster. Calibrate on your phone in PUBG Mobile's Training Grounds until one thumb flick lands cleanly without overshooting.</p>
          <input type="range" min="15" max="200" step="5" value="${Math.round(state.scopeSens * 100)}" class="qc-range" style="width:100%;" data-sens="scopeSens" />
        </div>`;
    }
  }

  function renderMathBlocks() {
    const blocks = el.sheetBody.querySelectorAll('.math-box');
    const targetDist = state.targets[0] ? Math.round(state.targets[0].z) : 180;
    blocks.forEach(box => {
      const kind = box.dataset.math;
      const B = ST.ballistics, P = ST.SIM_PHYSICS;
      let tex = '', fallback = '', note = '';
      if (kind === 'drop') {
        const tVal = B.flightTime(targetDist, P.muzzleSpeedSR).toFixed(2);
        const dropVal = B.dropDistance(targetDist, P.muzzleSpeedSR, P.gravity).toFixed(2);
        tex = `t = \\frac{d}{v_0} = \\frac{${targetDist}\\text{ m}}{600\\text{ m/s}} \\approx ${tVal}\\text{ s}, \\quad \\Delta y_{\\text{drop}} = \\frac{1}{2}g t^2 \\approx ${dropVal}\\text{ m}`;
        fallback = `<strong>Simplified Gravity Drop Formula:</strong><br/>Travel time <em>t = d / v<sub>0</sub> = ${targetDist} m / 600 m/s ≈ ${tVal} s</em><br/>Vertical drop <em>Δy = ½ · g · t² ≈ ${dropVal} m</em> (illustrative constant <em>g = 14 m/s²</em>, no drag).`;
        note = 'Variables: d = distance (m), v₀ = illustrative bullet speed (600 m/s), g = illustrative gravity (14 m/s², ignoring air drag).';
      } else if (kind === 'lead') {
        const spd = state.targets[0] ? state.targets[0].speed : 5.5;
        const tVal = B.flightTime(targetDist, P.muzzleSpeedSR).toFixed(2);
        const leadVal = B.leadDistance(spd, targetDist, P.muzzleSpeedSR).toFixed(2);
        tex = `t \\approx \\frac{${targetDist}\\text{ m}}{600\\text{ m/s}} = ${tVal}\\text{ s}, \\quad \\Delta x_{\\text{lead}} \\approx v_{\\perp} \\cdot t = ${spd.toFixed(1)}\\text{ m/s} \\cdot ${tVal}\\text{ s} \\approx ${leadVal}\\text{ m}`;
        fallback = `<strong>Simplified Lead Formula:</strong><br/>Travel time <em>t = d / v<sub>0</sub> ≈ ${tVal} s</em><br/>Horizontal lead <em>Δx = v<sub>⊥</sub> · t ≈ ${spd.toFixed(1)} m/s × ${tVal} s ≈ ${leadVal} m</em> ahead of runner.`;
        note = 'Variables: d = distance (m), v₀ = illustrative bullet speed (600 m/s), v⊥ = sideways target speed across sightline (m/s).';
      }
      if (kind) {
        let rendered = false;
        if (window.katex && typeof window.katex.render === 'function') {
          try {
            window.katex.render(tex, box, { displayMode: true, throwOnError: false });
            rendered = true;
          } catch { /* fall through */ }
        }
        if (!rendered) box.innerHTML = fallback;
        const noteEl = document.createElement('div');
        noteEl.className = 'math-note';
        noteEl.style.cssText = 'font-size:11px; color:#97a7ba; margin-top:4px;';
        noteEl.textContent = note;
        box.appendChild(noteEl);
      }
    });
  }

  function initSheetEvents() {
    el.sheetBody.addEventListener('click', (e) => {
      const optBtn = e.target.closest('[data-opt]');
      if (optBtn) {
        state[optBtn.dataset.opt] = optBtn.dataset.val;
        ST.ui.saveLayoutAndPrefs(); ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); renderSheetContent();
        return;
      }
      const togBtn = e.target.closest('[data-toggle]');
      if (togBtn) {
        state[togBtn.dataset.toggle] = !state[togBtn.dataset.toggle];
        ST.ui.saveLayoutAndPrefs(); renderSheetContent();
        return;
      }
      const actBtn = e.target.closest('[data-action="cycleGyro"]');
      if (actBtn) { ST.input.toggleGyroCycle(); }
    });
    el.sheetBody.addEventListener('input', (e) => {
      if (e.target.matches('[data-sens]')) {
        state[e.target.dataset.sens] = Number(e.target.value) / 100;
        ST.ui.saveLayoutAndPrefs();
        const card = e.target.closest('.setting-card');
        const h = card && card.querySelector('h4');
        if (h) {
          const label = h.childNodes[h.childNodes.length - 1];
          if (label && label.nodeType === 3) {
            label.textContent = label.textContent.replace(/(\d+)%/, `${e.target.value}%`);
          }
        }
      }
    });
  }

  ST.ui = ST.ui || {};
  ST.ui.renderSheetContent = renderSheetContent;
  ST.ui.renderMathBlocks = renderMathBlocks;
  ST.ui.initSheetEvents = initSheetEvents;
})(typeof window !== 'undefined' ? window : globalThis);
