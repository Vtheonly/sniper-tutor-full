/* ============================================================
   core/dom.js — cached DOM references + canvas contexts
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const byId = (id) => document.getElementById(id);

  ST.el = {
    workspace: byId('workspace'),
    playSurface: byId('playSurface'),
    canvas: byId('rangeCanvas'),
    insetPanel: byId('insetPanel'),
    insetCanvas: byId('insetCanvas'),
    tabSide: byId('tabSide'), tabTop: byId('tabTop'), btnCloseInset: byId('btnCloseInset'),
    btnPrev: byId('btnPrev'), btnNext: byId('btnNext'),
    btnRetry: byId('btnRetry'), btnReset: byId('btnReset'),
    btnAimMode: byId('btnAimMode'), btnPhoneHud: byId('btnPhoneHud'), btnMute: byId('btnMute'),
    btnSheet: byId('btnSheet'), btnHudEdit: byId('btnHudEdit'),
    stageBadge: byId('stageBadge'), stageTitle: byId('stageTitle'), stageStepper: byId('stageStepper'),
    instructionPill: byId('instructionPill'), instructionText: byId('instructionText'),
    feedbackBanner: byId('feedbackBanner'),
    fbTitle: byId('fbTitle'), fbBody: byId('fbBody'), fbGlyph: byId('fbGlyph'),
    btnReplay: byId('btnReplay'), btnDismissFb: byId('btnDismissFb'),
    stageQuickControls: byId('stageQuickControls'), pcKeyStrip: byId('pcKeyStrip'),
    sideSheet: byId('sideSheet'),
    sheetTabLesson: byId('sheetTabLesson'), sheetTabSettings: byId('sheetTabSettings'),
    btnCloseSheet: byId('btnCloseSheet'), sheetBody: byId('sheetBody'),
    editorToolbar: byId('editorToolbar'), edPreset2: byId('edPreset2'),
    edPreset3: byId('edPreset3'), edRestore: byId('edRestore'), edDone: byId('edDone'),
    edSelectedLabel: byId('edSelectedLabel'), edSize: byId('edSize'),
    edOpacity: byId('edOpacity'), edToggleLeftFire: byId('edToggleLeftFire'),
    portraitGuard: byId('portraitGuard'), btnPortraitFallback: byId('btnPortraitFallback'),
    txtWeapon: byId('txtWeapon'), txtAmmo: byId('txtAmmo'), txtModeTag: byId('txtModeTag'),
    gunProgressWrap: byId('gunProgressWrap'), gunProgressFill: byId('gunProgressFill'),
    pillPcAim: byId('pillPcAim'), txtPcAim: byId('txtPcAim'),
    pillHealth: byId('pillHealth'), hpFill: byId('hpFill'), txtHp: byId('txtHp'),
    pillExposure: byId('pillExposure'), txtExposure: byId('txtExposure'),
    hudLayer: byId('hudLayer'),
    joyMove: byId('joyMove'), joyKnob: byId('joyKnob'),
    btnFireLeft: byId('btnFireLeft'), btnFireRight: byId('btnFireRight'),
    btnScope: byId('btnScope'), lblScope: byId('lblScope'),
    btnCrouch: byId('btnCrouch'),
    btnReload: byId('btnReload'), lblReload: byId('lblReload'),
    btnPeekLeft: byId('btnPeekLeft'),
    btnPeekRight: byId('btnPeekRight'), btnWeapon: byId('btnWeapon'), lblWeapon: byId('lblWeapon'),
    btnHeal: byId('btnHeal'), btnCancelRelease: byId('btnCancelRelease'),
    btnRecenterGyro: byId('btnRecenterGyro')
  };

  ST.ctx = ST.el.canvas.getContext('2d');
  ST.insetCtx = ST.el.insetCanvas.getContext('2d');

  ST.CTRL_ELS = {
    joyMove: ST.el.joyMove, btnFireLeft: ST.el.btnFireLeft, btnFireRight: ST.el.btnFireRight,
    btnScope: ST.el.btnScope, btnCrouch: ST.el.btnCrouch, btnReload: ST.el.btnReload,
    btnPeekLeft: ST.el.btnPeekLeft, btnPeekRight: ST.el.btnPeekRight,
    btnWeapon: ST.el.btnWeapon, btnHeal: ST.el.btnHeal
  };
})(typeof window !== 'undefined' ? window : globalThis);