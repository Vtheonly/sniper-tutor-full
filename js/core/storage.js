/* ============================================================
   core/storage.js — persistence with in-memory fallback
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const memStore = {};

  function safeLoad(key, fallback) {
    try {
      const raw = window.localStorage ? window.localStorage.getItem(key) : memStore[key];
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return memStore[key] ? JSON.parse(memStore[key]) : fallback;
    }
  }

  function safeSave(key, val) {
    const raw = JSON.stringify(val);
    memStore[key] = raw;
    try { if (window.localStorage) window.localStorage.setItem(key, raw); } catch { /* ignore */ }
  }

  ST.storage = { safeLoad, safeSave };
})(typeof window !== 'undefined' ? window : globalThis);