/* ============================================================
   tests/run-tests.js — Node unit tests for the pure modules.
   Run:  node tests/run-tests.js
   Verifies math/geometry, ballistic formulas, the damage table
   and target construction — the exact numbers the guides print.
   ============================================================ */
'use strict';
const path = require('path');
const base = path.join(__dirname, '..');

// Load browser-independent modules in the same order the page uses.
require(path.join(base, 'js/core/config.js'));
require(path.join(base, 'js/core/math.js'));
require(path.join(base, 'js/core/storage.js'));
require(path.join(base, 'js/sim/ballistics.js'));
require(path.join(base, 'js/sim/targets.js'));
require(path.join(base, 'js/render/three3d/config3d.js'));
require(path.join(base, 'js/render/three3d/grip3d.js'));

const ST = globalThis.ST;
let passed = 0, failed = 0;

function ok(cond, name) {
  if (cond) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.error(`  FAIL  ${name}`); }
}
function eq(a, b, name, tol = 1e-9) {
  ok(Math.abs(a - b) <= tol, `${name}  (got ${a}, want ${b})`);
}
function section(t) { console.log(`\n== ${t} ==`); }

/* ---------- math helpers ---------- */
section('math helpers');
eq(ST.math.clamp(5, 0, 3), 3, 'clamp above hi');
eq(ST.math.clamp(-2, 0, 3), 0, 'clamp below lo');
eq(ST.math.clamp(2, 0, 3), 2, 'clamp inside');
eq(ST.math.lerp(0, 10, 0.25), 2.5, 'lerp 25%');
eq(ST.math.lerp(4, 6, 1), 6, 'lerp t=1');

const n3 = ST.math.normalize3({ x: 0, y: 0, z: 8 });
eq(Math.hypot(n3.x, n3.y, n3.z), 1, 'normalize3 unit length');
eq(n3.z, 1, 'normalize3 direction preserved');

const c3 = ST.math.cross3({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
ok(c3.x === 0 && c3.y === 0 && c3.z === 1, 'cross3 x̂×ŷ=ẑ');

ok(ST.math.shadeColor('#697482', 18) === 'rgb(123,134,148)', 'shadeColor +18');
ok(ST.math.shadeColor('#697482', -200) === 'rgb(0,0,0)', 'shadeColor clamps at 0');

const rng1 = ST.math.mulberry32(42), rng2 = ST.math.mulberry32(42);
ok(rng1() === rng2() && rng1() === rng2(), 'mulberry32 deterministic for same seed');

/* ---------- geometry: AABB & sphere raycasts ---------- */
section('geometry raycasts');
const box = { minX: -1, maxX: 1, minY: 0, maxY: 1, minZ: 5, maxZ: 6 };
let hit = ST.math.segmentIntersectsAABB({ x: 0, y: 0.5, z: 0 }, { x: 0, y: 0.5, z: 10 }, box);
ok(hit !== null && hit.point.z === 5, 'AABB: straight ray enters front face');
hit = ST.math.segmentIntersectsAABB({ x: 5, y: 0.5, z: 0 }, { x: 5, y: 0.5, z: 10 }, box);
ok(hit === null, 'AABB: parallel ray outside box misses');
hit = ST.math.segmentIntersectsAABB({ x: 0, y: 0.5, z: 5.5 }, { x: 0, y: 0.5, z: 8 }, box);
ok(hit !== null && hit.t === 0, 'AABB: origin inside box returns t=0');
hit = ST.math.segmentIntersectsAABB({ x: 0, y: 0.5, z: 6.5 }, { x: 0, y: 0.5, z: 8 }, box);
ok(hit === null, 'AABB: ray beyond box misses');

hit = ST.math.segmentSphereHit({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: 5 }, 1);
ok(hit !== null && Math.abs(hit.z - 4) < 1e-9, 'sphere: ray through center hits near face');
hit = ST.math.segmentSphereHit({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }, { x: 3, y: 3, z: 5 }, 1);
ok(hit === null, 'sphere: ray passing wide misses');

/* ---------- ballistics formulas (values the guides display) ---------- */
section('ballistic formulas');
const B = ST.ballistics, P = ST.SIM_PHYSICS;
eq(B.flightTime(300, P.muzzleSpeedSR), 0.5, 'flightTime 300m @ 600 m/s = 0.5 s');
eq(B.dropDistance(300, P.muzzleSpeedSR, P.gravity), 1.75, 'drop at 300 m = 1.75 m (½gt²)');
eq(B.dropDistance(80, P.muzzleSpeedSR, P.gravity), 0.5 * 14 * (80 / 600) ** 2, 'drop at 80 m matches ½gt²');
eq(B.leadDistance(5.5, 300, P.muzzleSpeedSR), 2.75, 'lead for 5.5 m/s runner at 300 m = 2.75 m');

/* ---------- damage table (illustrative model) ---------- */
section('damage table');
eq(ST.ballistics.computeDamage(true, 'HEAD', 0, 0), 108, 'SR head, no helmet = 108');
eq(ST.ballistics.computeDamage(true, 'HEAD', 2, 2), 108, 'SR head, Lv.2 helmet = 108');
eq(ST.ballistics.computeDamage(true, 'HEAD', 3, 2), 82, 'SR head, Lv.3 helmet = 82');
eq(ST.ballistics.computeDamage(true, 'BODY', 0, 0), 70, 'SR body, no vest = 70');
eq(ST.ballistics.computeDamage(true, 'BODY', 1, 1), 70, 'SR body, Lv.1 vest = 70 (only Lv.2+ protects)');
eq(ST.ballistics.computeDamage(true, 'BODY', 2, 2), 55, 'SR body, Lv.2 vest = 55');
eq(ST.ballistics.computeDamage(true, 'BODY', 3, 3), 46, 'SR body, Lv.3 vest = 46');
eq(ST.ballistics.computeDamage(true, 'LEGS', 3, 3), 38, 'SR legs = 38 (armor ignored)');
eq(ST.ballistics.computeDamage(false, 'HEAD', 3, 3), 36, 'AR head = 36');
eq(ST.ballistics.computeDamage(false, 'BODY', 0, 0), 19, 'AR body = 19');

/* ---------- target factory & hit zoning ---------- */
section('targets');
const t = ST.sim.makeTarget({ id: 'x', x: 2, z: 120, helmet: 0, vest: 0 });
ok(t.hp === 100 && t.maxHp === 100 && !t.knocked && !t.eliminated, 'makeTarget fresh state');
ok(t.mode === 'stationary' && t.dir === 1 && t.scale === 1, 'makeTarget defaults');
ok(t.stridePhase >= 0 && t.stridePhase < Math.PI * 2, 'makeTarget stride phase in [0,2π)');

// Head hit: bullet at head height crossing the target axis
const headY = t.yBase + P.headCenterY;
const zoneHead = ST.sim.checkTargetSegmentHit({ x: 2, y: headY, z: 119 }, { x: 2, y: headY, z: 121 }, t);
ok(zoneHead && zoneHead.zone === 'HEAD', 'zone: through-head segment = HEAD');
// Body hit: chest height
const zoneBody = ST.sim.checkTargetSegmentHit({ x: 2, y: 1.0, z: 119 }, { x: 2, y: 1.0, z: 121 }, t);
ok(zoneBody && zoneBody.zone === 'BODY', 'zone: through-chest segment = BODY');
// Legs hit below torsoMinY (0.78)
const zoneLegs = ST.sim.checkTargetSegmentHit({ x: 2, y: 0.3, z: 119 }, { x: 2, y: 0.3, z: 121 }, t);
ok(zoneLegs && zoneLegs.zone === 'LEGS', 'zone: through-legs segment = LEGS');
// Clear miss
const zoneMiss = ST.sim.checkTargetSegmentHit({ x: 6, y: 1.0, z: 119 }, { x: 6, y: 1.0, z: 121 }, t);
ok(zoneMiss === null, 'zone: wide segment misses');

/* ---------- preset layout sanity ---------- */
section('HUD presets');
for (const [name, preset] of Object.entries(ST.PRESET_LAYOUTS)) {
  const ids = Object.keys(preset);
  ok(ids.length === 10, `preset ${name} defines 10 controls`);
  ok(ids.every(id => preset[id].xPct >= 0 && preset[id].xPct <= 100 && preset[id].yPct >= 0 && preset[id].yPct <= 100), `preset ${name} coordinates within 0-100%`);
  ok(ids.every(id => preset[id].size >= 44 && preset[id].opacity > 0 && preset[id].opacity <= 1), `preset ${name} sizes/opacity valid`);
}

/* ---------- scope FOV monotonicity ---------- */
section('optics');
ok(ST.SCOPE_FOV[1] > ST.SCOPE_FOV[4] && ST.SCOPE_FOV[4] > ST.SCOPE_FOV[8], 'FOV decreases as magnification increases');
eq(ST.SCOPE_FOV[8], (2.52 * Math.PI) / 180, '8x FOV = 2.52°');

/* ---------- real 3D model registry ---------- */
section('3D model registry');
const T3 = ST.THREE3D;
const vres = T3.validate();
ok(vres.ok, `config3d validate() reports no errors${vres.ok ? '' : ': ' + vres.errors.join('; ')}`);
const M = T3.MODELS;
ok(!!M.person && !!M.SR && !!M.AR, 'registry defines person + SR + AR');
for (const k of ['person', 'SR', 'AR']) {
  ok(/^https:\/\//.test(M[k].cdn), `${k} downloads from an https internet CDN`);
  ok(typeof M[k].local === 'string' && M[k].local.startsWith('assets/models/'), `${k} has a local assets/models path`);
}
ok(M.person.targetHeight >= 1.5 && M.person.targetHeight <= 2.1, `person normalized to a real height (${M.person.targetHeight} m)`);
ok(M.SR.targetLength >= 0.9 && M.SR.targetLength <= 1.5, `sniper rifle real length (${M.SR.targetLength} m)`);
ok(M.AR.targetLength >= 0.6 && M.AR.targetLength <= 1.2, `assault rifle real length (${M.AR.targetLength} m)`);
ok(['idle', 'walk', 'run'].every(a => M.person.anim[a]), 'person animations idle/walk/run present');
for (const k of ['SR', 'AR']) {
  const a = M[k].anchors;
  /* VERIFIED ground truth (raw GLB rendered end-on + vision check):
     the muzzle sits at the model's +X end and the stock at -X, so the
     anchor fracs run: muzzle +1, butt-side grip negative, fore positive. */
  ok(a.muzzleFrac === 1, `${k} muzzle anchor at the barrel tip (+X end)`);
  ok(M[k].axisFlip === false, `${k} muzzle (+X) mapped onto forward, no flip`);
  ok(a.gripFrac < 0 && a.gripFrac >= -0.6, `${k} grip anchor on the butt-side of center`);
  ok(a.foreFrac > 0 && a.foreFrac <= 0.5, `${k} fore-grip anchor forward of center`);
}
ok(T3.LIB.three.startsWith('https://cdn.jsdelivr.net/') && T3.LIB.gltfLoader.startsWith('https://'),
   'three.js r147 + GLTFLoader load from CORS-open CDN');

/* ---------- control direction (inversion regression tests) ----------
   The camera basis is right-handed: forward = (sin yaw, 0, cos yaw) and
   screen-right = cross(forward, up) = (-cos yaw, 0, sin yaw). Turning the
   view to the screen-right side therefore means yaw DECREASES, and
   strafing screen-right means moving toward -X at yaw 0.             */
section('control direction');
const fwd0 = { x: Math.sin(0), y: 0, z: Math.cos(0) };
const right0 = ST.math.normalize3(ST.math.cross3(fwd0, { x: 0, y: 1, z: 0 }));
ok(right0.x === -1 && right0.z === 0, 'at yaw 0, screen-right is world -X');
const fwdUp = { x: Math.sin(0.4), y: 0, z: Math.cos(0.4) };
ok(fwdUp.x > 0 && fwdUp.x * right0.x < 0,
   'increasing yaw turns the view toward +X (screen-LEFT) → drag right must DECREASE yaw');
{
  /* stepPlayer with a stubbed state: joystick right (mv.x = +1) must
     move the player toward screen-right (-X at yaw 0) */
  ST.state = {
    player: { x: 0, z: 0, yaw: 0, pitch: 0, crouched: false, lean: 0,
              leanLerp: 0, crouchLerp: 0, hp: 100, healTimer: 0,
              swayPhase: 0, movingSpeed: 0 },
    scoped: false, scopeLerp: 0, weapon: 'SR',
    recoil: { pitchOffset: 0, yawOffset: 0, visualKick: 0, bloom: 0 },
    arCooldown: 0, boltCooldown: 0
  };
  ST.input = { getMoveVector: () => ({ x: 1, y: 0 }) };
  ST.ui = { updateHudStatus() {}, showFeedback() {} };
  try { require(path.join(base, 'js/sim/player.js')); } catch (e) { /* already loaded */ }
  ST.sim.stepPlayer(1.0);
  ok(ST.state.player.x < 0 && ST.state.player.z === 0,
     `joystick-right strafes screen-right, no drift downrange (x=${ST.state.player.x.toFixed(2)}, z=${ST.state.player.z.toFixed(2)})`);

  /* muzzle must sit to the shooter's screen-right and ahead of him */
  try { require(path.join(base, 'js/sim/physics.js')); } catch (e) { /* already loaded */ }
  const mz = ST.sim.getMuzzleWorldPos();
  ok(mz.x < 0 && mz.z > 0,
     `muzzle ahead and screen-right of the eye (x=${mz.x.toFixed(2)}, z=${mz.z.toFixed(2)})`);
}

/* ---------- grip calibration ("person holds the weapon") ---------- */
section('grip calibration');
const GR = ST.grip3d;
const g = GR.getGrip();
ok(Array.isArray(g.person.rightWristTarget) && g.person.rightWristTarget.length === 3,
   'rightWristTarget is a vec3 (soldier-local)');
const [wx, wy, wz] = g.person.rightWristTarget;
ok(wx > 0 && wx < 0.5, `wrist target on his right side (x=${wx} m)`);
ok(wy > 1 && wy < 1.6, `wrist target at chest/shoulder height (y=${wy} m)`);
ok(wz < 0 && wz > -0.6, `wrist target in front of the chest (z=${wz} m)`);
for (const k of ['SR', 'AR']) {
  ok(Array.isArray(g[k].pos) && Array.isArray(g[k].rot) && g[k].scale > 0,
     `grip.${k} pos/rot/scale well-formed`);
}

/* deepMerge semantics */
const dm = GR.deepMerge(
  { a: 1, b: { c: 2, d: 3 }, e: [1, 2, 3] },
  { b: { c: 9 }, e: [7], f: 4 }
);
ok(dm.a === 1 && dm.b.c === 9 && dm.b.d === 3 && dm.f === 4 && dm.e[0] === 7 && dm.e.length === 1,
   'deepMerge patches nested objects and replaces arrays');

/* ?grip64= URL override parsing (base64 JSON) */
const payload = { person: { rightWristTarget: [0.1, 1.1, -0.1] }, SR: { scale: 1.2 } };
const b64 = Buffer.from(JSON.stringify(payload)).toString('base64');
const parsed = GR.parseGripOverride(`?foo=1&grip64=${b64}`);
ok(parsed.grip && parsed.errors.length === 0, 'grip64: decodes valid base64 JSON');
const merged = GR.deepMerge(JSON.parse(JSON.stringify(g)), parsed.grip);
ok(merged.person.rightWristTarget[0] === 0.1 && merged.SR.scale === 1.2,
   'grip64: override wins over defaults');
ok(merged.person.spineFollow === g.person.spineFollow, 'grip64: untouched fields keep defaults');
const bad = GR.parseGripOverride('?grip64=%%%notbase64');
ok(bad.grip === null && bad.errors.length > 0, 'grip64: invalid payload reports errors');
ok(GR.parseGripOverride('').grip === null && GR.parseGripOverride('?other=1').grip === null,
   'grip64: absent parameter returns null grip, no errors');

/* export round-trip */
const exported = JSON.parse(GR.exportGripJSON());
ok(exported.person.rightWristTarget.join() === g.person.rightWristTarget.join(),
   'exportGripJSON round-trips the live calibration');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
