/* ============================================================
   ui/quick-controls.js — per-stage quick control chips
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const el = ST.el, state = ST.state;

  function addQuickBtn(container, label, onClick, isActive = false) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `qc-chip${isActive ? ' active' : ''}`;
    b.textContent = label;
    b.addEventListener('click', (ev) => {
      if (ev.detail > 0) b.blur(); // keep Space free for firing
      onClick();
    });
    container.appendChild(b);
  }

  function renderQuickControls() {
    el.stageQuickControls.innerHTML = '';
    const lesson = ST.LESSONS[state.stageIndex];
    if (lesson.quickControls) lesson.quickControls(state, el.stageQuickControls);
  }

  ST.ui = ST.ui || {};
  ST.ui.addQuickBtn = addQuickBtn;
  ST.ui.renderQuickControls = renderQuickControls;
})(typeof window !== 'undefined' ? window : globalThis);