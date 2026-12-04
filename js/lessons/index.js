/* ============================================================
   lessons/index.js — combines stage parts into the lesson list
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  ST.LESSONS = [...(ST.__stagesAtoE || []), ...(ST.__stagesFtoJ || [])];
})(typeof window !== 'undefined' ? window : globalThis);