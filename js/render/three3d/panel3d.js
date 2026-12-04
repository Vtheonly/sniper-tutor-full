/* ============================================================
   render/three3d/panel3d.js — the "3D Models" panel

   Shows which REAL models were downloaded (and from where),
   lets you preview animations, and exposes the grip calibration
   that makes the real person hold the real rifle: every number
   is a live slider (auto-saved), with reset / JSON export.
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  const SRC_LABEL = {
    local: 'local file (assets/models)',
    embedded: 'embedded offline model',
    internet: 'internet CDN (jsDelivr)'
  };

  function close() {
    const panel = document.getElementById('threePanel');
    const button = document.getElementById('btnModels3D');
    if (panel.contains(document.activeElement) || document.activeElement === button) document.activeElement.blur();
    ST.state.modelsOpen = false;
    panel.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
    const soldier = ST.three3d.getSoldier && ST.three3d.getSoldier();
    if (soldier) soldier.setPreview(null);
    panel.querySelectorAll('[data-preview]').forEach(b => b.classList.toggle('active', b.dataset.preview === 'auto'));
  }

  function open() {
    ST.nav.closeSheet();
    ST.nav.toggleHudEditor(false);
    ST.input.clearAllPointers();
    ST.input.exitPointerLock();
    ST.state.modelsOpen = true;
    document.getElementById('threePanel').classList.add('open');
    document.getElementById('btnModels3D').setAttribute('aria-expanded', 'true');
    document.querySelector('#threePanel .p3-close').focus({ preventScroll: true });
  }

  /* vec3 fields: [path, label, min, max, step, unit] */
  const VEC_FIELDS = [
    ['person.rightWristTarget',   'R wrist target', -1.5, 1.5, 0.01, 'm'],
    ['person.rightHand.rot',     'R hand',      -180, 180, 1, '°'],
    ['person.leftHand.rot',      'L hand',      -180, 180, 1, '°'],
    ['person.handOffset',        'Wrist offset', -0.4, 0.4, 0.005, 'm'],
    ['SR.pos',                   'SR pos',       -0.5, 0.5, 0.005, 'm'],
    ['SR.rot',                   'SR rot',      -180, 180, 1, '°'],
    ['AR.pos',                   'AR pos',       -0.5, 0.5, 0.005, 'm'],
    ['AR.rot',                   'AR rot',      -180, 180, 1, '°'],
    ['view.pos',                 'View pos',    -1.2, 1.2, 0.01, 'm'],
    ['view.rot',                 'View rot',    -180, 180, 1, '°']
  ];
  const SCALAR_FIELDS = [
    ['SR.scale', 'SR scale', 0.4, 2.2, 0.02, '×'],
    ['AR.scale', 'AR scale', 0.4, 2.2, 0.02, '×'],
    ['person.spineFollow', 'Spine follow', 0, 1.5, 0.05, '×']
  ];

  function getByPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
  }
  function setByPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (typeof o[keys[i]] !== 'object' || o[keys[i]] === null) o[keys[i]] = {};
      o = o[keys[i]];
    }
    o[keys[keys.length - 1]] = value;
  }

  function makeSlider(container, field, i) {
    const [path, label, min, max, step, unit] = field;
    const row = document.createElement('label');
    row.className = 'p3-slider';
    const current = getByPath(ST.grip3d.getGrip(), path);
    if (Array.isArray(current)) {
      /* vec3 → three sliders */
      for (let axis = 0; axis < 3; axis++) {
        const wrap = document.createElement('span');
        wrap.className = 'p3-axis';
        const key = document.createElement('span');
        key.textContent = ['X', 'Y', 'Z'][axis];
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.min = min; inp.max = max; inp.step = step;
        inp.value = current[axis];
        const val = document.createElement('span');
        val.className = 'p3-val';
        val.textContent = (+current[axis]).toFixed(Math.abs(step) < 1 ? 3 : 0) + unit;
        inp.addEventListener('input', () => {
          const vec = getByPath(ST.grip3d.getGrip(), path).slice();
          vec[axis] = parseFloat(inp.value);
          const patch = {};
          setByPath(patch, path, vec);
          ST.grip3d.setUserGrip(patch);
          val.textContent = (+inp.value).toFixed(Math.abs(step) < 1 ? 3 : 0) + unit;
        });
        wrap.append(key, inp, val);
        row.appendChild(wrap);
      }
      const cap = document.createElement('span');
      cap.className = 'p3-cap';
      cap.textContent = label;
      row.prepend(cap);
    } else {
      /* scalar */
      const cap = document.createElement('span');
      cap.className = 'p3-cap';
      cap.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = min; inp.max = max; inp.step = step;
      inp.value = current;
      const val = document.createElement('span');
      val.className = 'p3-val';
      val.textContent = String(current) + unit;
      inp.addEventListener('input', () => {
        const patch = {};
        setByPath(patch, path, parseFloat(inp.value));
        ST.grip3d.setUserGrip(patch);
        val.textContent = inp.value + unit;
      });
      row.append(cap, inp, val);
    }
    container.appendChild(row);
  }

  function init() {
    const panel = document.getElementById('threePanel');
    if (!panel) return;
    const body = panel.querySelector('.p3-body');
    body.innerHTML = '';

    /* --- status section --- */
    const status = document.createElement('div');
    status.className = 'p3-sec';
    status.innerHTML =
      '<div class="p3-title">Real 3D models (downloaded)</div>' +
      '<table class="p3-status"><tbody>' +
      '<tr><td>Person</td><td id="p3SrcPerson">' + (ST.three3d.active ? '' : 'loading…') + '</td></tr>' +
      '<tr><td>Sniper rifle</td><td id="p3SrcSR">' + (ST.three3d.active ? '' : 'loading…') + '</td></tr>' +
      '<tr><td>Assault rifle</td><td id="p3SrcAR">' + (ST.three3d.active ? '' : 'loading…') + '</td></tr>' +
      '<tr><td>Engine</td><td>three.js r147 (bundled)</td></tr>' +
      (ST.three3d.error ? '<tr><td colspan="2" class="p3-err">3D failed: ' +
        String(ST.three3d.error).replace(/[<>]/g, '') + ' — using 2D fallback</td></tr>' : '') +
      '</tbody></table>';
    body.appendChild(status);

    if (ST.three3d.error && ST.three3d.error === 'WebGL unavailable') {
      open();
    }

    /* --- render controls --- */
    const render = document.createElement('div');
    render.className = 'p3-sec';
    render.innerHTML = '<div class="p3-title">Render</div>';
    const btnToggle = document.createElement('button');
    btnToggle.className = 'mini-btn accent';
    btnToggle.id = 'p3BtnToggle';
    btnToggle.type = 'button';
    btnToggle.textContent = ST.three3d.enabled ? '3D render: ON' : '3D render: OFF';
    btnToggle.addEventListener('click', () => {
      ST.three3d.toggle();
    });
    render.appendChild(btnToggle);
    render.insertAdjacentHTML('beforeend',
      '<div class="p3-note">3D shows the real downloaded person & rifles. ' +
      'OFF returns to the original 2D canvas renderer.</div>');
    body.appendChild(render);

    /* --- animation preview --- */
    const animSec = document.createElement('div');
    animSec.className = 'p3-sec';
    animSec.innerHTML = '<div class="p3-title">Person animation</div>';
    const animRow = document.createElement('div');
    animRow.className = 'p3-btnrow';
    const ANIMS = [
      ['auto', 'Auto (game)'], ['idle', 'Idle'], ['walk', 'Walk'],
      ['run', 'Run'], ['tpose', 'T-pose']
    ];
    for (const [kind, lbl] of ANIMS) {
      const b = document.createElement('button');
      b.className = 'mini-btn' + (kind === 'auto' ? ' active' : '');
      b.type = 'button';
      b.dataset.preview = kind;
      b.textContent = lbl;
      b.addEventListener('click', () => {
        const s = ST.three3d.getSoldier && ST.three3d.getSoldier();
        if (s) s.setPreview(kind === 'auto' ? null : kind);
        animRow.querySelectorAll('.mini-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      });
      animRow.appendChild(b);
    }
    animSec.appendChild(animRow);
    animSec.insertAdjacentHTML('beforeend',
      '<div class="p3-note">Auto follows your movement: idle → walk → run. ' +
      'The rifle stays in the right hand in every animation (arm pose is ' +
      'overridden after the animation step).</div>');
    body.appendChild(animSec);

    /* --- grip calibration --- */
    const gripSec = document.createElement('div');
    gripSec.className = 'p3-sec';
    gripSec.innerHTML =
      '<div class="p3-title">Grip calibration — “how the person holds the weapon”</div>' +
      '<div class="p3-note">Right hand = rifle mount point; left forearm aims ' +
      'at the handguard. Tune live — changes apply instantly &amp; are saved.</div>';
    const sliders = document.createElement('div');
    sliders.className = 'p3-sliders';
    for (let i = 0; i < VEC_FIELDS.length; i++) makeSlider(sliders, VEC_FIELDS[i], i);
    for (let i = 0; i < SCALAR_FIELDS.length; i++) makeSlider(sliders, SCALAR_FIELDS[i], i);
    gripSec.appendChild(sliders);

    const row = document.createElement('div');
    row.className = 'p3-btnrow';
    const btnReset = document.createElement('button');
    btnReset.className = 'mini-btn'; btnReset.type = 'button';
    btnReset.textContent = 'Reset defaults';
    btnReset.addEventListener('click', () => {
      ST.grip3d.resetUserGrip();
      const open = panel.classList.contains('open');
      init();
      panel.classList.toggle('open', open);
    });
    const btnExport = document.createElement('button');
    btnExport.className = 'mini-btn'; btnExport.type = 'button';
    btnExport.textContent = 'Copy grip JSON';
    btnExport.addEventListener('click', () => {
      const json = ST.grip3d.exportGripJSON();
      const ta = document.createElement('textarea');
      ta.value = json;
      gripSec.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) { /* keep selected */ }
      if (navigator.clipboard) navigator.clipboard.writeText(json).catch(() => {});
      setTimeout(() => ta.remove(), 2500);
    });
    const btnClear = document.createElement('button');
    btnClear.className = 'mini-btn'; btnClear.type = 'button';
    btnClear.textContent = 'Clear saved';
    btnClear.addEventListener('click', () => {
      ST.grip3d.resetUserGrip();
      const open = panel.classList.contains('open');
      init();
      panel.classList.toggle('open', open);
    });
    row.append(btnReset, btnExport, btnClear);
    gripSec.appendChild(row);
    gripSec.insertAdjacentHTML('beforeend',
      '<div class="p3-note">Share a tuning via URL: <code>?grip64=&lt;base64 json&gt;</code></div>');
    body.appendChild(gripSec);

    /* --- credits --- */
    const credits = document.createElement('div');
    credits.className = 'p3-sec';
    credits.innerHTML =
      '<div class="p3-title">Model sources &amp; licenses</div>' +
      '<ul class="p3-credits">' +
      '<li><b>Soldier</b> — three.js examples (Mixamo character), free demo asset</li>' +
      '<li><b>Sniper &amp; assault rifles</b> — Quaternius “50 Low-poly Guns”, <b>CC0</b></li>' +
      '</ul>' +
      '<div class="p3-note">See <code>assets/models/CREDITS.md</code> and <code>docs/3d-models.md</code>.</div>';
    body.appendChild(credits);

    /* open/close wiring — bound once per page load, not per re-init */
    if (!init._wired) {
      init._wired = true;
      const btnClose = panel.querySelector('.p3-close');
      if (btnClose) btnClose.addEventListener('click', close);
      const btnModels = document.getElementById('btnModels3D');
      if (btnModels) btnModels.addEventListener('click', () => {
        ST.state.modelsOpen ? close() : open();
      });
      const btnTop3D = document.getElementById('btn3D');
      if (btnTop3D) btnTop3D.addEventListener('click', () => {
        btnTop3D.blur();
        ST.three3d.toggle();
      });
    }

    ST.panel3d = {
      open, close,
      onProgress(key, tag, loaded, total) {
        const cells = {
          person: document.getElementById('p3SrcPerson'),
          SR: document.getElementById('p3SrcSR'),
          AR: document.getElementById('p3SrcAR')
        };
        const c = cells[key];
        if (c) {
          c.textContent = tag === 'internet' ? 'internet CDN…' : 'local…';
          if (loaded && total) c.title = (loaded / 1024 | 0) + ' / ' + (total / 1024 | 0) + ' KB';
        }
      },
      onReady(models) {
        const set = (id, v) => {
          const c = document.getElementById(id);
          if (c) c.textContent = SRC_LABEL[v] || v;
        };
        set('p3SrcPerson', models.person.sourceUsed);
        set('p3SrcSR', models.SR.sourceUsed);
        set('p3SrcAR', models.AR.sourceUsed);
      },
      syncToggleState() {
        const b = document.getElementById('p3BtnToggle');
        if (b) b.textContent = ST.three3d.enabled ? '3D render: ON' : '3D render: OFF';
        const tb = document.getElementById('btn3D');
        if (tb) {
          tb.textContent = ST.three3d.enabled ? '3D' : '2D';
          tb.classList.toggle('primary', ST.three3d.enabled);
        }
      }
    };
    ST.panel3d.syncToggleState();
    if (ST.three3d.active) ST.panel3d.onReady({
      person: { sourceUsed: ST.three3d.stats.sourcePerson },
      SR: { sourceUsed: ST.three3d.stats.sourceSR },
      AR: { sourceUsed: ST.three3d.stats.sourceAR }
    });
  }

  /* top-bar render toggle button */
  window.addEventListener('DOMContentLoaded', () => { init(); });
  if (document.readyState !== 'loading') init();
})(typeof window !== 'undefined' ? window : globalThis);
