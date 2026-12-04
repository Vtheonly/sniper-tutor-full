/* ============================================================
   lessons/stages-a-e.js — lesson stages A..E
   PC simulator inputs are clearly separated from the PUBG Mobile
   phone gameplay controls & concepts being taught.
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const makeTarget = (o) => ST.sim.makeTarget(o);
  const setDropDistance = (s, d) => ST.sim.setDropDistance(s, d);
  const addQuickBtn = (c, label, onClick, isActive) => ST.ui.addQuickBtn(c, label, onClick, isActive);

  const STAGES_A_TO_E = [
    {
      id: 'A', title: 'Basic Controls & Aiming',
      shortAction: 'PC: Click range to aim with Mouse → Right-Click (F) to Scope → Left-Click (Space) to Fire at 75m target.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMode = 'tap'; s.scopeMag = 4; s.scoped = false;
        s.suppressor = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: 0.2, z: 75, mode: 'stationary', scale: 1.22, helmet: 0, vest: 0, label: 'Beginner Target (75m)' })];
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Verified Mechanics</span><span class="ep-tag ep-beginner">Phone Gameplay</span></div>
          <h3>📱 On Your Phone (PUBG Mobile)</h3>
          <ul>
            <li><strong>Left Thumb (Movement Stick):</strong> Walks your character left/right/forward without turning where you look.</li>
            <li><strong>Right Thumb (Camera Drag):</strong> Swiping open screen rotates your aim direction.</li>
            <li><strong>Normal Crosshair vs. Scoped Reticle:</strong> Unscoped hipfire uses wide bars and sprays inaccurately. <strong>ADS (Aim Down Sights)</strong> opens your scope to show the precise <strong>reticle</strong> inside zoomed glass.</li>
            <li><strong>Bolt-Action Rifle &amp; Reloading:</strong> Fires one strong bullet at a time, cycles the bolt between shots, and reloads a fresh magazine when empty. If the reticle sits off-target when fired, the shot misses.</li>
          </ul>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Operating This PC Simulator</h3>
          <ul>
            <li><strong>Aim:</strong> Click the open range to lock your mouse and aim smoothly (press <strong>Esc</strong> anytime to free the cursor, or press <strong>M</strong> for Click-and-Drag mode).</li>
            <li><strong>Scope (ADS):</strong> <strong>Right-Click</strong> or <strong>F</strong>.</li>
            <li><strong>Fire / Reload / Move:</strong> <strong>Left-Click</strong> or <strong>Space</strong> to shoot · <strong>R</strong> to reload · <strong>W/A/S/D</strong> to walk.</li>
          </ul>
          <p class="sheet-note">Watch the semi-transparent Phone HUD buttons light up as you press PC keys so you connect each action to its phone thumb/finger position.</p>
        </div>`
    },
    {
      id: 'B', title: 'Crosshair Placement Before Scoping',
      shortAction: 'PC: Click Spawn Off-Angle → align unscoped crosshair near target BEFORE Right-Click (F) Scoping.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: -0.38, pitch: 0.015, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: 1.5, z: 110, mode: 'stationary', helmet: 1, vest: 1, label: 'Target (110m)' })];
        s.stageMeta = { lastPreScopeErrDeg: null };
      },
      quickControls(s, c) {
        addQuickBtn(c, 'Spawn Off-Angle Trial', () => {
          s.scoped = false;
          s.player.yaw = (Math.random() < 0.5 ? -1 : 1) * (0.33 + Math.random() * 0.14);
          s.player.pitch = (Math.random() - 0.5) * 0.03;
          ST.ui.updateHudStatus();
          ST.ui.showFeedback('warn', 'Off-Angle Trial Ready', 'Notice how far away you are looking. Align your unscoped crosshair near the target BEFORE pressing Right-Click (F) to scope.');
        });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (Zendex)</span><span class="ep-tag ep-verified">Phone Gameplay</span></div>
          <h3>📱 On Your Phone: Pre-Align Before Opening Your Scope</h3>
          <p>An <strong>8x scope</strong> shrinks your field of view dramatically. On a phone screen, opening your scope while facing 20° away forces a slow, awkward thumb drag across zoomed glass just to find the enemy.</p>
          <p><strong>Zendex's beginner rule:</strong> Sweep with your right thumb so the normal unscoped crosshair sits near the enemy <em>first</em>, then tap <strong>SCOPE</strong>. Your 8x reticle opens right beside the target and only needs a tiny fingertip micro-correction.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Practice Drill on PC</h3>
          <p>Click <strong>Spawn Off-Angle Trial</strong>, then compare scoping immediately with <strong>Right-Click / F</strong> versus aiming the normal crosshair near the target first. The simulator reports your exact <strong>pre-scope angle error</strong> (&gt;15° vs &lt;3°).</p>
        </div>`
    },
    {
      id: 'C', title: 'Sensitivity & Calibration',
      shortAction: 'PC: Snap Left ↔ Right targets (100m) while comparing Low 18%, Mid 60%, and High 185% sensitivity.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = true; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [
          makeTarget({ id: 'tL', x: 10.5,  z: 100, mode: 'stationary', helmet: 1, vest: 1, label: 'Left (100m)' }),
          makeTarget({ id: 'tR', x: -10.5, z: 100, mode: 'stationary', helmet: 1, vest: 1, label: 'Right (100m)' })
        ];
      },
      quickControls(s, c) {
        addQuickBtn(c, 'Low 18%', () => { s.scopeSens = 0.18; ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls(); }, s.scopeSens <= 0.25);
        addQuickBtn(c, 'Mid 60%', () => { s.scopeSens = 0.60; ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls(); }, s.scopeSens > 0.25 && s.scopeSens < 1.3);
        addQuickBtn(c, 'High 185%', () => { s.scopeSens = 1.85; ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls(); }, s.scopeSens >= 1.3);
        const lbl = document.createElement('span');
        lbl.className = 'qc-label';
        lbl.textContent = `${Math.round(s.scopeSens * 100)}%`;
        const rng = document.createElement('input');
        rng.type = 'range'; rng.min = '10'; rng.max = '220'; rng.step = '5';
        rng.value = String(Math.round(s.scopeSens * 100)); rng.className = 'qc-range';
        rng.addEventListener('input', () => {
          s.scopeSens = Number(rng.value) / 100;
          lbl.textContent = `${rng.value}%`;
          ST.ui.saveLayoutAndPrefs();
        });
        rng.addEventListener('change', () => { ST.ui.renderQuickControls(); });
        c.append(lbl, rng);
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Verified Phone Categories</span><span class="ep-tag ep-beginner">Phone Calibration</span></div>
          <h3>📱 On Your Phone: Camera vs. ADS vs. Gyroscope</h3>
          <ul>
            <li><strong>Camera Sensitivity:</strong> Turn speed on your phone when dragging <em>without</em> pressing Fire.</li>
            <li><strong>ADS Sensitivity:</strong> Aim drag speed <em>while holding Fire</em> (used during AR sprays or while holding Release-mode Fire).</li>
            <li><strong>Gyroscope Sensitivity:</strong> Tilting your phone to make fine aim corrections (<em>Off</em>, <em>Scope On</em>, or <em>Always On</em>).</li>
          </ul>
          <p><strong>Why there is no universal "best" code:</strong> Phone screen widths and thumb lengths differ. Instead of copying pro codes, calibrate on your phone in PUBG Mobile's Training Grounds using a repeatable flick test.</p>
        </div>
        <div class="guide-block pc-box">
          <h3>🖥️ Feeling the Principle on PC</h3>
          <p>PC mouse DPI differs from a phone touchscreen, so use this drill to feel <strong>under-sensitivity vs. over-sensitivity</strong>:</p>
          <ol>
            <li>Try <strong>Low 18%</strong>: wide mouse sweeps barely reach across to the other target.</li>
            <li>Try <strong>High 185%</strong>: tiny nudges overshoot right past the head.</li>
            <li>Find the middle ground where one smooth movement lands on target—then repeat that exact drill with your thumb/gyro on your phone!</li>
          </ol>
        </div>`
    },
    {
      id: 'D', title: 'Tap vs. Release Firing',
      shortAction: 'PC: Try Tap vs Release. In Release: HOLD Left-Click (or Space) to scope & aim, RELEASE to fire (Right-Click / X cancels).',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'release'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.showInset = false;
        s.features = { crouch: false, peek: false, weaponSwitch: true, heal: false, reload: true, opponentFire: false, insetAllowed: false };
        s.targets = [makeTarget({ id: 't1', x: 1.6, z: 110, mode: 'stationary', helmet: 1, vest: 1, label: 'Target (110m)' })];
      },
      quickControls(s, c) {
        addQuickBtn(c, 'Tap Mode', () => { s.fireMode = 'tap'; s.releaseArmed = false; s.scoped = false; ST.ui.saveLayoutAndPrefs(); ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); }, s.fireMode === 'tap');
        addQuickBtn(c, 'Release Mode', () => { s.fireMode = 'release'; s.releaseArmed = false; s.scoped = false; ST.ui.saveLayoutAndPrefs(); ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); }, s.fireMode === 'release');
        addQuickBtn(c, `Scope: ${s.scopeMode.toUpperCase()}`, () => {
          const order = ['tap', 'hold', 'mixed'];
          s.scopeMode = order[(order.indexOf(s.scopeMode) + 1) % order.length];
          ST.ui.saveLayoutAndPrefs(); ST.ui.renderQuickControls();
        });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Phone Settings</span><span class="ep-tag ep-creator">Zendex</span></div>
          <h3>📱 On Your Phone: Scope Mode vs. Firing Mode</h3>
          <p><strong>Scope Mode</strong> (<em>Tap</em>, <em>Hold</em>, or <em>Mixed</em>) and <strong>Bolt-Action Firing Mode</strong> (<em>Tap</em> vs. <em>Release</em>) are two separate PUBG Mobile settings.</p>
          <ul>
            <li><strong>Tap Mode:</strong> Tap Scope with one finger, settle aim, tap Fire. Easiest for calm 2-thumb beginners.</li>
            <li><strong>Release Mode:</strong> Press &amp; hold Fire to open scope automatically, drag onto the head, and lift your finger to shoot.</li>
          </ul>
          <p><strong>Quickscoping</strong> (rapid hold-and-release snaps) is an optional later skill—master deliberate accuracy first.</p>
        </div>
        <div class="guide-block pc-box">
          <div class="tag-row"><span class="ep-tag ep-sim">Simulator Convenience</span></div>
          <h3>🖥️ Testing Both Modes on PC</h3>
          <p>In <strong>Release Mode</strong>, hold <strong>Left-Click</strong> (or <strong>Space</strong>) to arm and scope, aim with your mouse, and release to fire. Press <strong>Right-Click</strong>, <strong>X</strong>, or <strong>V</strong> (weapon swap) while holding to cancel without firing. (The <strong>✕ CANCEL SHOT</strong> button is a simulator convenience; on your phone, players swap weapons or tap the opposite trigger to cancel.)</p>
        </div>`
    },
    {
      id: 'E', title: 'Distance & Bullet Drop',
      shortAction: 'PC: Select 300m → shoot dead-center → see drop in Replay (T) → aim higher & adjust.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP';
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, reload: true, opponentFire: false, insetAllowed: true };
        setDropDistance(s, 300);
      },
      quickControls(s, c) {
        [80, 150, 225, 300].forEach(d => {
          addQuickBtn(c, `${d}m`, () => { setDropDistance(s, d); ST.ui.renderQuickControls(); }, Math.round(s.targets[0].z) === d);
        });
        addQuickBtn(c, `${s.scopeMag}x`, () => { s.scopeMag = s.scopeMag === 8 ? 4 : 8; ST.ui.updateHudStatus(); ST.ui.renderQuickControls(); });
        addQuickBtn(c, s.showInset ? 'Inset: On' : 'Inset: Off', () => { s.showInset = !s.showInset; ST.ui.updateInsetVisibility(); ST.ui.renderQuickControls(); }, s.showInset);
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-verified">Verified Principle</span><span class="ep-tag ep-creator">Zendex &amp; Bushka</span><span class="ep-tag ep-sim">Illustrative Ballistics</span></div>
          <h3>Bullet Travel Time &amp; Gravity Drop</h3>
          <p>Gravity pulls projectiles downward while they travel downrange. At <strong>80 m</strong> drop is tiny, whereas at <strong>300 m</strong> aiming straight at the head drops below the target.</p>
          <ul>
            <li><strong>Step 1:</strong> Set distance to <strong>300 m</strong>, aim dead-center, fire, and press <strong>T</strong> (or click <strong>Replay</strong>) to watch the arc in the <strong>Drop Inset</strong>.</li>
            <li><strong>Step 2:</strong> Raise your reticle above the target using the dots below center as rough visual references, then fire again.</li>
            <li><strong>Important Phone Caution:</strong> Scope markings are visual references, <em>not</em> universal distance guarantees—switching between <strong>4x</strong> and <strong>8x</strong> (scroll wheel or button), changing sniper rifle velocity, or shooting downhill (Bushka) changes how high you aim!</li>
          </ul>
          <div class="math-box" data-math="drop"></div>
        </div>`
    }
  ];

  ST.__stagesAtoE = STAGES_A_TO_E;
})(typeof window !== 'undefined' ? window : globalThis);