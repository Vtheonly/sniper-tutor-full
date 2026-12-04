'use strict';
let assertionCount = 0;
const assert = new Proxy(require('node:assert/strict'), {
  get(target, key) {
    const value = target[key];
    return typeof value === 'function' ? (...args) => { assertionCount++; return value(...args); } : value;
  }
});
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const base = path.resolve(__dirname, '..');
(async () => {
  const server = http.createServer((req, res) => {
    const file = path.resolve(base, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
    if (req.url === '/favicon.ico') { res.writeHead(204).end(); return; }
    fs.readFile(file, (err, data) => { if (err) res.writeHead(404).end(); else res.end(data); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
      args: ['--no-sandbox', '--enable-unsafe-swiftshader'], headless: true
    });
    for (const file of ['index.html', 'sniper-tutor-single.html']) {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
      page.setDefaultTimeout(15000);
      const errors = [];
      const consoleErrors = [];
      page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
      page.on('pageerror', e => errors.push(e.message));
      const networkRequests = [];
      page.on('request', req => { if (/^https?:/.test(req.url())) networkRequests.push(req.url()); });
      if (file.includes('single')) await page.context().setOffline(true);
      await page.goto(file.includes('single') ? 'file://' + path.join(base, file)
        : `http://127.0.0.1:${server.address().port}/${file}`);
      await page.waitForFunction(() => ST.three3d.active, null, { timeout: 30000 });
      // Keep the 220 ms Tap/Hold boundary independent of CI rendering speed.
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
      for (let i = 0; i < 10; i++) {
        await page.evaluate(i => ST.app.loadStage(i), i);
        await page.clock.runFor(70);
        assert.equal(await page.evaluate(() => ST.state.stageIndex), i);
        assert.equal(await page.evaluate(() => ST.state.ammo.SR), 5);
      }
      await page.evaluate(() => ST.app.loadStage(0));
      // Real pointer lock: mouse fire and RMB ADS, then Esc returns the cursor.
      await page.mouse.click(600, 300);
      await page.waitForFunction(() => ST.state.pointerLocked && document.pointerLockElement === ST.el.playSurface);
      // The app deliberately ignores the first captured event to prevent a jump.
      // Wait for its handler, then consume that event before asserting rotation.
      await page.evaluate(() => {
        window.lockWarmupSeen = false;
        window.addEventListener('mousemove', () => { window.lockWarmupSeen = true; }, { once: true });
      });
      await page.mouse.move(10, 5); await page.clock.runFor(32);
      assert.equal(await page.evaluate(() => window.lockWarmupSeen), true, 'First captured mouse event was delivered');
      const capturedYaw = await page.evaluate(() => {
        window.capturedMove = null;
        window.captureMotion = e => {
          if (e.movementX > 0 && e.movementX <= 250) window.capturedMove = ST.state.player.yaw;
        };
        window.addEventListener('mousemove', window.captureMotion);
        return ST.state.player.yaw;
      });
      // Headless CDP uses a (0,0) lock origin and also emits a reverse warp.
      // Inspect the real positive movement event before that synthetic recenter.
      await page.mouse.move(20, 10); await page.clock.runFor(32);
      assert.equal(await page.evaluate(yaw => window.capturedMove !== null && window.capturedMove < yaw, capturedYaw), true, 'Captured mouse turns the camera right');
      await page.evaluate(() => window.removeEventListener('mousemove', window.captureMotion));
      await page.mouse.click(600, 300, { button: 'right' });
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      await page.mouse.click(600, 300);
      assert.equal(await page.evaluate(() => ST.state.ammo.SR), 4);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.pointerLockElement);
      await page.evaluate(() => ST.app.loadStage(0));
      await page.keyboard.press('f');
      await page.clock.runFor(500);
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      await page.keyboard.press('Space');
      assert.equal(await page.evaluate(() => ST.state.ammo.SR), 4);
      await page.evaluate(() => ST.app.loadStage(0));
      // Fixed-step timing must count each bolt cooldown only once.
      assert.equal(await page.evaluate(() => {
        ST.state.boltCooldown = 1;
        ST.app.stepSimulation(0.1);
        return Math.round(ST.state.boltCooldown * 100);
      }), 90);
      // Esc / pointer-lock loss cancels an armed shot, without firing.
      await page.evaluate(() => {
        ST.app.loadStage(0); ST.state.fireMode = 'release';
        ST.input.pressFire(); document.dispatchEvent(new Event('pointerlockchange'));
      });
      assert.equal(await page.evaluate(() => ST.state.releaseArmed), false);
      assert.equal(await page.evaluate(() => ST.state.ammo.SR), 5);
      // Drag fallback supports RMB and Space; phone layout remains editable.
      await page.evaluate(() => { ST.app.loadStage(0); ST.state.pcAimMode = 'drag'; });
      await page.mouse.click(600, 300, { button: 'right' });
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      const yaw = await page.evaluate(() => ST.state.player.yaw);
      await page.mouse.move(600, 300); await page.mouse.down();
      await page.mouse.move(620, 300); await page.mouse.up();
      assert.ok(await page.evaluate(yaw => ST.state.player.yaw < yaw, yaw));
      await page.keyboard.press('Space');
      assert.equal(await page.evaluate(() => ST.state.ammo.SR), 4);
      await page.keyboard.down('w');
      await page.keyboard.press('g');
      assert.equal(await page.evaluate(() => ST.input.isKeyboardMoving()), false);
      await page.keyboard.up('w');
      await page.locator('#btnCloseSheet').click();
      await page.locator('#btnHudEdit').click();
      assert.equal(await page.evaluate(() => ST.state.hudEditing), true);
      await page.locator('#edDone').click();
      // Keyboard controls reproduce the phone's configured hold/mixed behavior.
      await page.evaluate(() => { ST.app.loadStage(6); ST.state.scopeMode = 'hold'; ST.state.leanMode = 'hold'; });
      await page.keyboard.down('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      await page.keyboard.up('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), false);
      await page.keyboard.down('q');
      assert.equal(await page.evaluate(() => ST.state.player.lean), -1);
      await page.keyboard.down('e');
      assert.equal(await page.evaluate(() => ST.state.player.lean), 1);
      await page.keyboard.up('e');
      assert.equal(await page.evaluate(() => ST.state.player.lean), -1);
      await page.keyboard.up('q');
      assert.equal(await page.evaluate(() => ST.state.player.lean), 0);
      await page.evaluate(() => { ST.state.scopeMode = 'mixed'; ST.state.leanMode = 'mixed'; });
      await page.keyboard.press('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      await page.keyboard.press('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), false);
      await page.keyboard.down('f');
      await page.clock.runFor(250);
      await page.keyboard.up('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), false);
      await page.keyboard.press('q');
      assert.equal(await page.evaluate(() => ST.state.player.lean), -1);
      await page.keyboard.press('q');
      assert.equal(await page.evaluate(() => ST.state.player.lean), 0);
      await page.keyboard.down('q');
      await page.clock.runFor(250);
      await page.keyboard.up('q');
      assert.equal(await page.evaluate(() => ST.state.player.lean), 0);
      // Blur cancels a held scope; toolbar/editor focus must not trap Escape.
      await page.evaluate(() => { ST.state.scopeMode = 'hold'; });
      await page.keyboard.down('f');
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await page.keyboard.up('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), false);
      await page.locator('#btnHudEdit').click();
      const position = await page.evaluate(() => [ST.state.player.x, ST.state.player.z, ST.state.player.yaw]);
      await page.keyboard.down('w'); await page.keyboard.down('ArrowRight');
      await page.clock.runFor(100);
      await page.keyboard.up('w'); await page.keyboard.up('ArrowRight');
      assert.deepEqual(await page.evaluate(() => [ST.state.player.x, ST.state.player.z, ST.state.player.yaw]), position);
      await page.locator('#edSize').focus();
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => ST.state.hudEditing), false);
      await page.locator('#btnSheet').click();
      await page.locator('#btnCloseSheet').focus();
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => ST.state.sheetOpen), false);
      await page.keyboard.down('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      await page.keyboard.up('f');
      // An unrelated Space keyup cannot fire a shot armed by a phone pointer.
      await page.evaluate(() => { ST.app.loadStage(3); ST.input.pressFire(); });
      await page.keyboard.up('Space');
      assert.equal(await page.evaluate(() => ST.state.releaseArmed), true);
      assert.equal(await page.evaluate(() => ST.state.ammo.SR), 5);
      // Weapon switching must finish before another release shot can be armed.
      await page.evaluate(() => { ST.input.clearAllPointers(); ST.state.swapTimer = 1; ST.input.pressFire(); });
      assert.equal(await page.evaluate(() => ST.state.releaseArmed), false);
      await page.evaluate(() => ST.app.loadStage(0));
      await page.evaluate(() => { ST.state.pcAimMode = 'drag'; ST.state.scopeMode = 'mixed'; });
      await page.mouse.click(600, 300, { button: 'right' });
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      await page.mouse.click(600, 300, { button: 'right' });
      assert.equal(await page.evaluate(() => ST.state.scoped), false);
      await page.evaluate(() => { ST.state.phoneHudMode = 'on'; ST.ui.applyHudLayout(); });
      await page.locator('#btnFireRight').click({ button: 'right' });
      assert.equal(await page.evaluate(() => ST.state.ammo.SR), 5);
      await page.locator('#btnSheet').click();
      await page.mouse.click(600, 300, { button: 'right' });
      assert.equal(await page.evaluate(() => ST.state.scoped), false);
      await page.locator('#btnCloseSheet').click();
      for (const width of [1024, 1366, 1920]) {
        await page.setViewportSize({ width, height: 768 });
        assert.equal(await page.locator('#topBar button').evaluateAll(buttons => buttons.every(b => {
          const r = b.getBoundingClientRect();
          return r.width === 0 || (r.left >= 0 && r.right <= innerWidth + 1);
        })), true, `Toolbar fits at ${width}px`);
      }
      await desktopRegressions(page, file);
      assert.deepEqual(errors, [], `${file} has no runtime errors`);
      assert.deepEqual(consoleErrors, [], `${file} has no console errors`);
      if (file.includes('single')) assert.deepEqual(networkRequests, [], 'Offline edition makes zero network requests');
      else assert.ok(networkRequests.every(url => url.startsWith(`http://127.0.0.1:${server.address().port}/`)), 'Modular edition uses only local assets');
      await page.close();
      console.log(`PASS ${file}: desktop, 10 lessons, 3D/models, input isolation, exact Tap/Hold boundary, offline, console`);
      await mobileRegressions(browser, server, file);
    }
    fs.writeFileSync(path.join(base, 'test-results', 'browser-summary.json'), JSON.stringify({
      status: 'passed', assertions: assertionCount, editions: ['modular HTTP', 'standalone file:// offline'],
      desktopWidths: [1024, 1366, 1920], mobileSizes: ['844x390', '667x375', '390x844 portrait guard']
    }, null, 2) + '\n');
    console.log(`PASS all browser scenarios: ${assertionCount} assertions`);
  } catch (error) {
    fs.mkdirSync(path.join(base, 'test-results'), { recursive: true });
    fs.writeFileSync(path.join(base, 'test-results', 'failure.txt'), error.stack || String(error));
    if (browser) {
      let i = 0;
      for (const context of browser.contexts()) for (const page of context.pages()) {
        await page.screenshot({ path: path.join(base, 'test-results', `failure-${i++}.png`), timeout: 5000 }).catch(() => {});
      }
    }
    throw error;
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(err => { console.error(err); process.exitCode = 1; });

async function desktopRegressions(page, file) {
  console.log(`CHECK ${file}: movement and weapon controls`);
  await page.evaluate(() => { ST.three3d.enabled = false; });
  const snapshot = () => page.evaluate(() => [ST.state.player.x, ST.state.player.z, ST.state.player.yaw, ST.state.ammo.SR, ST.state.ammo.AR, ST.state.player.pitch, ST.state.scopeMag]);
  await page.evaluate(() => { ST.app.loadStage(7); ST.state.pcAimMode = 'drag'; ST.state.scopeMode = 'tap'; });
  const beforeMove = await snapshot();
  await page.keyboard.down('w'); await page.keyboard.down('ArrowRight');
  await page.clock.runFor(100);
  await page.keyboard.up('w'); await page.keyboard.up('ArrowRight');
  const afterMove = await snapshot();
  assert.ok(afterMove[1] > beforeMove[1] && afterMove[2] < beforeMove[2], 'W advances and right arrow turns right');
  // Equal elapsed simulation time must give equal cardinal/diagonal speed.
  const distances = [];
  for (const keys of [['w'], ['w', 'd']]) {
    await page.evaluate(() => ST.app.loadStage(7));
    for (const key of keys) await page.keyboard.down(key);
    distances.push(await page.evaluate(() => {
      const p = ST.state.player, start = [p.x, p.z];
      ST.input.keyboardTick(0.1); ST.sim.stepPlayer(0.1);
      return Math.hypot(p.x - start[0], p.z - start[1]);
    }));
    for (const key of keys) await page.keyboard.up(key);
  }
  assert.ok(Math.abs(distances[0] - distances[1]) < 1e-8, 'Diagonal movement is normalized');
  await page.keyboard.press('c');
  assert.equal(await page.evaluate(() => ST.state.player.crouched), true);
  await page.keyboard.press('v'); await page.clock.runFor(600);
  assert.equal(await page.evaluate(() => ST.state.weapon), 'AR');
  await page.keyboard.down('Space'); await page.clock.runFor(350); await page.keyboard.up('Space');
  assert.ok(await page.evaluate(() => ST.state.ammo.AR < 29), 'AR holds fire repeatedly');
  await page.keyboard.press('r'); await page.clock.runFor(4000);
  assert.equal(await page.evaluate(() => ST.state.ammo.AR), 30);

  console.log(`CHECK ${file}: exact peek/scope threshold`);
  // Test each side of the real 220ms boundary, including overlapping Mixed keys.
  await page.evaluate(() => { ST.app.loadStage(6); ST.state.scopeMode = ST.state.leanMode = 'mixed'; });
  for (const key of ['f', 'q']) {
    await page.keyboard.down(key); await page.clock.runFor(219); await page.keyboard.up(key);
    assert.equal(await page.evaluate(k => k === 'f' ? ST.state.scoped : ST.state.player.lean, key), key === 'f' ? true : -1);
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(k => k === 'f' ? ST.state.scoped : ST.state.player.lean, key), key === 'f' ? false : 0);
    await page.keyboard.down(key); await page.clock.runFor(220); await page.keyboard.up(key);
    assert.equal(await page.evaluate(k => k === 'f' ? ST.state.scoped : ST.state.player.lean, key), key === 'f' ? false : 0);
  }
  await page.keyboard.down('q'); await page.keyboard.down('e'); await page.clock.runFor(220); await page.keyboard.up('e');
  assert.equal(await page.evaluate(() => ST.state.player.lean), -1, 'Releasing E restores held Mixed Q');
  await page.keyboard.up('q');
  assert.equal(await page.evaluate(() => ST.state.player.lean), 0);

  // Both render toggles, all model previews, persistent grip changes, reset, Escape.
  await page.evaluate(() => ST.app.loadStage(0));
  console.log(`CHECK ${file}: model interactions and panel isolation`);
  await page.evaluate(() => { ST.three3d.enabled = true; });
  const frames = await page.evaluate(() => ST.three3d.stats.frames);
  await page.clock.runFor(32);
  assert.ok(await page.evaluate(n => ST.three3d.stats.frames > n, frames));
  assert.ok(await page.evaluate(() => {
    let meshes = 0; ST.three3d.getScene().traverse(o => { if (o.isMesh) meshes++; }); return meshes > 20;
  }), 'World contains rendered model geometry');
  await page.locator('#btn3D').click(); await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => ST.three3d.enabled), false);
  assert.equal(await page.locator('#btn3D').textContent(), '2D');
  await page.locator('#btn3D').click();
  assert.equal(await page.evaluate(() => ST.three3d.enabled), true);
  await page.keyboard.down('w');
  await page.locator('#btnModels3D').click();
  assert.equal(await page.evaluate(() => ST.state.modelsOpen && !ST.input.isKeyboardMoving()), true);
  await page.keyboard.up('w');
  const frozen = await snapshot();
  // Click outside the panel: inputs stay blocked until it is closed.
  await page.mouse.move(350, 300); await page.mouse.down(); await page.mouse.move(380, 315); await page.mouse.up();
  for (const key of ['w', 'ArrowRight', 'f', 'q', 'Space', ']']) await page.keyboard.down(key);
  await page.mouse.wheel(0, 100);
  await page.clock.runFor(100);
  for (const key of ['w', 'ArrowRight', 'f', 'q', 'Space', ']']) await page.keyboard.up(key);
  assert.deepEqual(await snapshot(), frozen, 'Models blocks movement, aiming, fire and navigation');
  assert.equal(await page.evaluate(() => document.pointerLockElement), null);
  await page.locator('#p3BtnToggle').click();
  assert.equal(await page.evaluate(() => ST.three3d.enabled), false);
  await page.locator('#p3BtnToggle').click();
  assert.equal(await page.evaluate(() => ST.three3d.enabled), true);
  for (const kind of ['idle', 'walk', 'run', 'tpose', 'auto']) {
    await page.locator(`[data-preview="${kind}"]`).click(); await page.clock.runFor(32);
    assert.equal(await page.locator(`[data-preview="${kind}"]`).getAttribute('class'), 'mini-btn active');
    assert.equal(await page.evaluate(() => ST.three3d.getSoldier().previewTPose), kind === 'tpose');
  }
  const gripBefore = await page.evaluate(() => ST.grip3d.getGrip().person.rightWristTarget[0]);
  await page.locator('#threePanel input[type=range]').first().focus();
  await page.keyboard.press('ArrowRight');
  assert.ok(await page.evaluate(v => ST.grip3d.getGrip().person.rightWristTarget[0] > v, gripBefore));
  await page.getByRole('button', { name: 'Reset defaults', exact: true }).click();
  assert.equal(await page.evaluate(() => ST.grip3d.getGrip().person.rightWristTarget[0]), gripBefore);
  assert.match(await page.locator('#p3SrcPerson').textContent(), /local|embedded/);
  await page.locator('#threePanel input[type=range]').first().focus();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => ST.state.modelsOpen), false);
  await page.keyboard.press('f');
  assert.equal(await page.evaluate(() => ST.state.scoped), true, 'Keyboard recovers after Models Escape');
  await page.locator('#btnModels3D').click(); await page.locator('#threePanel .p3-close').click();
  await page.keyboard.press('f');
  assert.equal(await page.evaluate(() => ST.state.scoped), false, 'Keyboard recovers after Models close button');
  await page.evaluate(() => ST.app.loadStage(3));
  await page.keyboard.down('Space');
  assert.equal(await page.evaluate(() => ST.state.releaseArmed), true);
  await page.locator('#btnModels3D').click(); await page.keyboard.up('Space');
  assert.equal(await page.evaluate(() => ST.state.releaseArmed), false);
  assert.equal(await page.evaluate(() => ST.state.ammo.SR), 5, 'Opening Models cancels release shot');
  await page.locator('#btnSheet').click();
  assert.equal(await page.evaluate(() => ST.state.sheetOpen && !ST.state.modelsOpen), true);
  await page.locator('#sheetTabSettings').click();
  await page.locator('[data-opt=scopeMode][data-val=hold]').click();
  assert.equal(await page.evaluate(() => ST.state.scopeMode), 'hold');
  await page.keyboard.press('Escape');
  await page.keyboard.down('f'); assert.equal(await page.evaluate(() => ST.state.scoped), true);
  await page.keyboard.up('f'); assert.equal(await page.evaluate(() => ST.state.scoped), false);
  await page.locator('#btnModels3D').click(); await page.locator('#btnHudEdit').click();
  assert.equal(await page.evaluate(() => ST.state.hudEditing && !ST.state.modelsOpen), true);
  await page.keyboard.press('Escape');
  await page.evaluate(() => ST.app.loadStage(0));
  await page.locator('#btnHudEdit').click();
  const layoutBefore = await page.evaluate(() => ({ ...ST.state.layout.btnFireRight }));
  const trigger = await page.locator('#btnFireRight').boundingBox();
  await page.mouse.move(trigger.x + trigger.width / 2, trigger.y + trigger.height / 2);
  await page.mouse.down(); await page.mouse.move(trigger.x + trigger.width / 2 + 24, trigger.y + trigger.height / 2 + 12); await page.mouse.up();
  assert.ok(await page.evaluate(v => ST.state.layout.btnFireRight.xPct > v.xPct && ST.state.layout.btnFireRight.yPct > v.yPct, layoutBefore), 'Phone layout drag updates saved positions');
  await page.locator('#edRestore').click(); await page.locator('#edDone').click();
  await page.evaluate(() => ST.ui.hideFeedback());
  fs.mkdirSync(path.join(base, 'test-results'), { recursive: true });
  await page.screenshot({ path: path.join(base, 'test-results', file + '-desktop.png') });
}

async function mobileRegressions(browser, server, file) {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  if (file.includes('single')) await context.setOffline(true);
  const page = await context.newPage(), errors = [], consoleErrors = [], networkRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('request', r => { if (/^https?:/.test(r.url())) networkRequests.push(r.url()); });
  await page.goto(file.includes('single') ? 'file://' + path.join(base, file) : `http://127.0.0.1:${server.address().port}/${file}`);
  await page.waitForFunction(() => ST.three3d.active, null, { timeout: 30000 });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const cdp = await context.newCDPSession(page), touches = new Map();
  async function touch(type, id, point) {
    if (point) touches.set(id, { id, x: point.x, y: point.y });
    const released = type === 'touchEnd' ? touches.get(id) : null;
    if (type === 'touchEnd') touches.delete(id);
    if (type === 'touchCancel') touches.clear();
    // For a partial release, CDP expects the released point, not the remaining fingers.
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: released ? [released] : [...touches.values()] });
  }
  async function center(selector) {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box && box.width >= 30 && box.height >= 30, selector + ' has a usable touch target');
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const hit = await page.evaluate(({ selector, point }) => {
      const node = document.querySelector(selector), hit = document.elementFromPoint(point.x, point.y);
      return node.contains(hit) ? null : { stage: ST.state.stageIndex, hit: hit && hit.outerHTML.slice(0, 200), point, viewport: [innerWidth, innerHeight] };
    }, { selector, point });
    assert.equal(hit, null, selector + ' is not obscured: ' + JSON.stringify(hit));
    return point;
  }
  await page.evaluate(() => { ST.three3d.enabled = false; });
  for (const size of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
    console.log(`CHECK ${file}: mobile ${size.width}px`);
    await page.setViewportSize(size);
    await page.clock.runFor(100);
    assert.equal(await page.locator('#topBar button').evaluateAll(nodes => nodes.every(n => {
      const r = n.getBoundingClientRect(); return r.width === 0 || (r.left >= 0 && r.right <= innerWidth + 1);
    })), true, 'Mobile toolbar fits');
    assert.ok(await page.locator('#playSurface').evaluate(n => n.getBoundingClientRect().height > 180), 'Landscape range retains usable height');
    for (let stage = 0; stage < 10; stage++) {
      await page.evaluate(stage => { ST.app.loadStage(stage); ST.state.phoneHudMode = 'on'; ST.ui.applyHudLayout(); }, stage);
      await page.clock.runFor(16);
      for (const control of await page.locator('#hudLayer .hud-control:not(.hidden-ctrl)').evaluateAll(nodes => nodes.map(n => '#' + n.id))) await center(control);
      await page.locator('#btnSheet').tap();
      await page.waitForTimeout(300); // CSS transitions use the compositor clock.
      assert.equal(await page.evaluate(() => ST.state.sheetOpen), true);
      assert.match(await page.locator('#sheetBody').innerText(), /phone|Phone|thumb|finger/i);
      await page.locator('#btnCloseSheet').tap();
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => ST.state.sheetOpen), false);
    }
    await page.evaluate(() => { ST.app.loadStage(6); ST.state.scopeMode = ST.state.leanMode = 'mixed'; });
    for (const [selector, prop, on] of [['#btnScope', 'scope', true], ['#btnPeekLeft', 'lean', -1]]) {
      const point = await center(selector);
      const value = () => page.evaluate(p => p === 'scope' ? ST.state.scoped : ST.state.player.lean, prop);
      const off = prop === 'scope' ? false : 0;
      await touch('touchStart', 1, point); await page.clock.runFor(219); await touch('touchEnd', 1);
      assert.equal(await value(), on, 'Mixed touch under 220ms toggles on');
      await touch('touchStart', 1, point); await touch('touchEnd', 1);
      assert.equal(await value(), off, 'Second Mixed tap toggles off');
      await touch('touchStart', 1, point); await page.clock.runFor(220); await touch('touchEnd', 1);
      assert.equal(await value(), off, 'Mixed touch at 220ms releases');
      await touch('touchStart', 1, point); await touch('touchCancel', 1);
      assert.equal(await value(), off, 'Canceled touch cannot leave scope/peek stuck');
    }
    await page.evaluate(() => { ST.state.leanMode = 'hold'; });
    const left = await center('#btnPeekLeft'), right = await center('#btnPeekRight');
    await touch('touchStart', 1, left); await touch('touchStart', 2, right);
    assert.equal(await page.evaluate(() => ST.state.player.lean), 1);
    await touch('touchEnd', 2);
    assert.equal(await page.evaluate(() => ST.state.player.lean), -1, 'Other held touch peek resumes');
    await touch('touchEnd', 1);
    assert.equal(await page.evaluate(() => ST.state.player.lean), 0);
    // Simultaneous movement, camera drag and fire are separate phone fingers.
    await page.evaluate(() => { ST.app.loadStage(0); ST.state.scopeMode = 'tap'; });
    const joy = await center('#joyMove'), fire = await center('#btnFireRight');
    const surface = await page.locator('#playSurface').boundingBox();
    const aim = { x: surface.x + surface.width * 0.58, y: surface.y + surface.height * 0.48 };
    const start = await page.evaluate(() => [ST.state.player.x, ST.state.player.yaw]);
    await touch('touchStart', 1, joy);
    await touch('touchMove', 1, { x: joy.x + 26, y: joy.y });
    await touch('touchStart', 2, aim);
    await touch('touchMove', 2, { x: aim.x + 20, y: aim.y });
    await touch('touchStart', 3, fire); await touch('touchEnd', 3);
    await page.clock.runFor(100);
    assert.ok(await page.evaluate(v => ST.state.player.x < v[0] && ST.state.player.yaw < v[1], start), 'Multi-touch movement and aim both work');
    assert.equal(await page.evaluate(() => ST.state.ammo.SR), 4);
    await touch('touchEnd', 2); await touch('touchEnd', 1);
    assert.deepEqual(await page.evaluate(() => ST.input.getMoveVector()), { x: 0, y: 0 });
    await page.evaluate(() => ST.app.loadStage(3));
    const trigger = await center('#btnFireRight');
    await touch('touchStart', 1, trigger);
    assert.equal(await page.evaluate(() => ST.state.releaseArmed), true);
    await touch('touchCancel', 1);
    assert.equal(await page.evaluate(() => ST.state.releaseArmed), false);
    assert.equal(await page.evaluate(() => ST.state.ammo.SR), 5);
    await touch('touchStart', 1, trigger); await touch('touchEnd', 1);
    assert.equal(await page.evaluate(() => ST.state.ammo.SR), 4, 'Release trigger fires on finger lift');
    await page.locator('#btnModels3D').tap();
    assert.equal(await page.evaluate(() => ST.state.modelsOpen), true);
    await page.locator('#p3BtnToggle').tap(); await page.locator('#p3BtnToggle').tap();
    await page.locator('#threePanel .p3-close').tap();
    await page.evaluate(() => { ST.app.loadStage(0); ST.three3d.enabled = true; ST.panel3d.syncToggleState(); });
    await page.clock.runFor(32);
    await page.screenshot({ path: path.join(base, 'test-results', file + `-mobile-${size.width}.png`) });
    await page.evaluate(() => { ST.three3d.enabled = false; });
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.clock.runFor(120);
  assert.equal(await page.locator('#portraitGuard').evaluate(n => n.classList.contains('visible')), true);
  await page.locator('#btnPortraitFallback').tap();
  assert.equal(await page.locator('#portraitGuard').evaluate(n => n.classList.contains('visible')), false);
  assert.deepEqual(errors, [], file + ' mobile runtime errors');
  assert.deepEqual(consoleErrors, [], file + ' mobile console errors');
  if (file.includes('single')) assert.deepEqual(networkRequests, [], 'Mobile offline edition makes zero network requests');
  else assert.ok(networkRequests.every(url => url.startsWith(`http://127.0.0.1:${server.address().port}/`)), 'Mobile modular edition uses only local assets');
  await context.close();
  console.log(`PASS ${file}: mobile 844/667px, 10 lessons, real multi-touch, peek/scope/cancel, 3D, portrait, console`);
}
