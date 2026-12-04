/* ============================================================
   lessons/stages-f-j.js — lesson stages F..J definitions
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const makeTarget = (o) => ST.sim.makeTarget(o);
  const setMovingPattern = (s, p) => ST.sim.setMovingPattern(s, p);
  const addQuickBtn = (c, label, onClick, isActive) => ST.ui.addQuickBtn(c, label, onClick, isActive);

  const STAGES_F_TO_J = [
    {
      id: 'F', title: 'Moving Targets & Leading',
      shortAction: 'Tap ▶ Start → lead ahead of where runner WILL be when bullet arrives → check Replay.',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP';
        s.showInset = true; s.insetMode = 'top'; s.targetRunning = false;
        s.features = { crouch: false, peek: false, weaponSwitch: false, heal: false, opponentFire: false, insetAllowed: true };
        setMovingPattern(s, 'sideways');
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause' : '▶ Start', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        [['sideways', 'Sideways'], ['toward', 'Toward/Away'], ['patrol', 'Patrol'], ['random', 'Zig-Zag']].forEach(([k, lbl]) => {
          addQuickBtn(c, lbl, () => { setMovingPattern(s, k); s.targetRunning = true; ST.ui.renderQuickControls(); }, s.stageMeta.pattern === k);
        });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (Bushka &amp; Zendex)</span><span class="ep-tag ep-sim">Simplified Lead Model</span></div>
          <h3>Leading Moving Enemies</h3>
          <p><strong>Leading</strong> means aiming where a moving enemy <em>will be</em> when your round arrives—not where they stood when you tapped Fire.</p>
          <ul>
            <li><strong>Sideways runs &amp; Patrols:</strong> Consistent sideways speed lets you measure a clean lead ahead of their chest/head.</li>
            <li><strong>Toward / Away:</strong> Almost zero sideways motion across your sightline—minimal horizontal lead needed!</li>
            <li><strong>Random Zig-Zag:</strong> Rapid unpredictable turns punish early shots; wait for a straight line or pause (Zendex).</li>
          </ul>
          <div class="math-box" data-math="lead"></div>
        </div>`
    },
    {
      id: 'G', title: 'Cover, Peeking & Exposure',
      shortAction: 'Line up behind cover → Peek / Stand → fire fast → return to cover BEFORE reaction timer fills.',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0.015, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        // Bug fix: showInset was never set for this stage before (it silently
        // inherited whatever the previous stage left behind).
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: true, peek: true, weaponSwitch: false, heal: false, opponentFire: true, insetAllowed: true };
        s.targets = [makeTarget({ id: 'eCov', x: 0.4, z: 140, mode: 'stationary', helmet: 2, vest: 2, label: 'Enemy Sniper (140m)' })];
        Object.assign(s.opponent, { exposureTimer: 0, lastPeekBucket: null, repeatCount: 0, alertText: 'COVERED' });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.viewMode === 'TPP' ? 'View: TPP' : 'View: FPP', () => { s.viewMode = s.viewMode === 'TPP' ? 'FPP' : 'TPP'; ST.ui.renderQuickControls(); });
        addQuickBtn(c, 'Reset Exposure', () => { s.player.hp = 100; s.opponent.exposureTimer = 0; s.opponent.repeatCount = 0; ST.ui.updateHudStatus(); });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (The Bushka)</span><span class="ep-tag ep-verified">TPP Barrel Clearance</span></div>
          <h3>Prepare → Peek → Settle → Fire → Return</h3>
          <ul>
            <li><strong>Pre-align behind cover:</strong> Line up your crosshair in TPP before stepping/standing/leaning out, then duck back immediately after firing.</li>
            <li><strong>Don't repeat the same angle:</strong> Re-peeking the exact same cover spot triggers faster enemy lock-on—move between the brick wall, center wall, and right rock.</li>
            <li><strong>TPP Camera vs. Rifle Muzzle:</strong> Your TPP camera sits behind your right shoulder, so you can see around cover even when your barrel is blocked (watch for <strong>⊗ BARREL BLOCKED BY COVER</strong>).</li>
          </ul>
          <p class="ep-tag ep-sim">Simulated Enemy Reaction Model: educational timing only, not exact PUBG bot/player behavior.</p>
        </div>`
    },
    {
      id: 'H', title: 'Shot Selection & Follow-Up',
      shortAction: 'Land a body hit on the armored runner → tap SR→AR to finish before they reach cover!',
      setup(s) {
        Object.assign(s.player, { x: 0, z: -1.2, yaw: 0, pitch: 0.008, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 4; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'top';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: false, opponentFire: false, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'tRun', x: -5, z: 95, mode: 'sideways', speed: 3.8, rangeX: 7, helmet: 2, vest: 2, squadMate: true, label: 'Lv.2 Armored Runner (95m)' }),
          makeTarget({ id: 'tL3',  x: 9,  z: 120, mode: 'stationary', helmet: 3, vest: 2, label: 'Lv.3 Sniper (120m)' })
        ];
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause' : '▶ Run', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        addQuickBtn(c, 'Respawn', () => { ST.LESSONS[7].setup(s); ST.ui.renderQuickControls(); });
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Bushka &amp; Zendex</span><span class="ep-tag ep-sim">Illustrative Armor &amp; HP</span></div>
          <h3>When to Take Body Shots, AR Follow-Ups &amp; Knocks</h3>
          <ul>
            <li><strong>Headshot vs. Body Shot:</strong> Take headshots on stationary targets; take reliable body hits on fast strafing targets.</li>
            <li><strong>Why body hits don't instant-kill:</strong> Armor reduces bullet damage (illustrative Lv.2 Vest hit = <strong>55 dmg</strong>). Against a full-HP Lv.3 Helmet, even a bolt headshot leaves them hurt (~18 HP here) rather than instant-knocked.</li>
            <li><strong>Weapon-Switch Follow-Up:</strong> Tap <strong>SR → AR</strong> immediately after a body hit instead of waiting for the bolt cycle ("first round starts at zero" — Bushka).</li>
            <li><strong>Squad Knock ≠ Kill:</strong> A knocked player drops to crawl toward cover for revive; without a push or finish, distant knocks are "empty calories."</li>
          </ul>
        </div>`
    },
    {
      id: 'I', title: 'Positioning & Awareness',
      shortAction: 'Spot skyline vs hill-blend targets, test Suppressor, Heal before peeking, and relocate!',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0.03, pitch: 0.012, crouched: false, lean: 0, hp: 62 });
        s.weapon = 'SR'; s.fireMode = 'tap'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.suppressor = false; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'top';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: true, opponentFire: true, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'tSky',  x: -11, z: 165, yBase: 6.2, mode: 'stationary', helmet: 2, vest: 2, skyline: true, label: 'Skyline Target (165m)' }),
          makeTarget({ id: 'tCamo', x: 8.5, z: 135, yBase: 0,   mode: 'patrol', speed: 2.2, rangeX: 3.5, helmet: 2, vest: 2, camo: true, label: 'Hill-Blend Target (135m)' })
        ];
        Object.assign(s.opponent, { exposureTimer: 0, repeatCount: 0 });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.suppressor ? 'Suppressor: ON' : 'Suppressor: OFF', () => {
          s.suppressor = !s.suppressor;
          ST.ui.showFeedback('warn', s.suppressor ? 'Suppressor On' : 'Suppressor Off',
            s.suppressor
              ? 'Muzzle flash disappears, making you harder to spot—but bullet tracers & hit indicators still reveal your general angle, so relocate!'
              : 'Bright muzzle flash helps distant snipers spot your exact cover edge.');
          ST.ui.renderQuickControls();
        }, s.suppressor);
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-creator">Creator Advice (The Bushka)</span><span class="ep-tag ep-beginner">Awareness</span></div>
          <h3>Field Craft &amp; Smart Decisions</h3>
          <ul>
            <li><strong>Avoid skylines:</strong> Notice how the left target on the ridge stands out starkly against bright sky, while the right target blends with hillside tones until it moves.</li>
            <li><strong>Suppressors don't grant invisibility:</strong> Hiding flash helps, yet you still must relocate after firing.</li>
            <li><strong>Heal before challenging:</strong> You start hurt (<strong>62 HP</strong>). Tap <strong>+ HEAL</strong> behind cover before peeking!</li>
            <li><strong>Push &amp; duel judgment:</strong> Avoid ego-peeking bad angles and only push a knock when cover/angles are safe.</li>
          </ul>
        </div>`
    },
    {
      id: 'J', title: 'Combined Practical Challenge',
      shortAction: 'Clear all 4 range threats combining pre-aim, drop, lead, cover peeks, heal & AR follow-up.',
      setup(s) {
        Object.assign(s.player, { x: -1.9, z: -0.35, yaw: 0, pitch: 0.01, crouched: false, lean: 0, hp: 100 });
        s.weapon = 'SR'; s.scopeMag = 8; s.scoped = false; s.viewMode = 'TPP'; s.targetRunning = true;
        s.showInset = true; s.insetMode = 'side';
        s.features = { crouch: true, peek: true, weaponSwitch: true, heal: true, opponentFire: true, insetAllowed: true };
        s.targets = [
          makeTarget({ id: 'c1', x: -10,  z: 120, mode: 'stationary', helmet: 2, vest: 2, label: 'Cover Sniper (120m)' }),
          makeTarget({ id: 'c2', x: 3,    z: 210, mode: 'sideways', speed: 5.2, rangeX: 9, helmet: 2, vest: 2, label: 'Sprint Runner (210m)' }),
          makeTarget({ id: 'c3', x: -1.5, z: 280, mode: 'stationary', helmet: 2, vest: 2, label: 'Long Target (280m)' }),
          makeTarget({ id: 'c4', x: 11,   z: 95,  mode: 'patrol', speed: 3.4, rangeX: 4, helmet: 2, vest: 2, label: 'Flanker (95m)' })
        ];
        s.challengeStats = { shots: 0, hits: 0, headshots: 0, preScopeOffsets: [], exposures: [], coverBlockedShots: 0 };
        Object.assign(s.opponent, { exposureTimer: 0, repeatCount: 0 });
      },
      quickControls(s, c) {
        addQuickBtn(c, s.targetRunning ? '⏸ Pause' : '▶ Resume', () => { s.targetRunning = !s.targetRunning; ST.ui.renderQuickControls(); }, s.targetRunning);
        addQuickBtn(c, `${s.scopeMag}x`, () => { s.scopeMag = s.scopeMag === 8 ? 4 : 8; ST.ui.renderQuickControls(); });
        addQuickBtn(c, s.showOverlays ? 'Overlays: ON' : 'Overlays: OFF', () => { s.showOverlays = !s.showOverlays; ST.ui.renderQuickControls(); }, s.showOverlays);
        addQuickBtn(c, 'Feedback Summary', () => ST.ui.showChallengeDiagnostic());
      },
      guideHtml: () => `
        <div class="guide-block">
          <div class="tag-row"><span class="ep-tag ep-beginner">Synthesis Drill</span></div>
          <h3>Combined Range Challenge</h3>
          <p>Eliminate all 4 threats using any HUD layout and firing mode you prefer. Toggle <strong>Overlays: OFF</strong> for realistic unassisted practice, and tap <strong>Feedback Summary</strong> anytime for habit diagnostics (pre-scope aim, exposure duration, drop/lead habits, cover clearance).</p>
        </div>`
    }
  ];

  ST.__stagesFtoJ = STAGES_F_TO_J;
})(typeof window !== 'undefined' ? window : globalThis);
