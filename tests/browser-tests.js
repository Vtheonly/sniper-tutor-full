'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const base = path.resolve(__dirname, '..');
(async () => {
  const server = http.createServer((req, res) => {
    const file = path.resolve(base, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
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
      page.on('pageerror', e => errors.push(e.message));
      if (file.includes('single')) await page.route('https://**/*', route => route.abort());
      await page.goto(file.includes('single') ? 'file://' + path.join(base, file)
        : `http://127.0.0.1:${server.address().port}/${file}`);
      await page.waitForFunction(() => ST.three3d.active, null, { timeout: 30000 });
      for (let i = 0; i < 10; i++) {
        await page.evaluate(i => ST.app.loadStage(i), i);
        await page.waitForTimeout(70);
        assert.equal(await page.evaluate(() => ST.state.stageIndex), i);
        assert.equal(await page.evaluate(() => ST.state.ammo.SR), 5);
      }
      await page.evaluate(() => ST.app.loadStage(0));
      // Real pointer lock: mouse fire and RMB ADS, then Esc returns the cursor.
      await page.mouse.click(600, 300);
      await page.waitForFunction(() => document.pointerLockElement === ST.el.playSurface);
      await page.mouse.click(600, 300, { button: 'right' });
      assert.equal(await page.evaluate(() => ST.state.scoped), true);
      await page.mouse.click(600, 300);
      assert.equal(await page.evaluate(() => ST.state.ammo.SR), 4);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.pointerLockElement);
      await page.evaluate(() => ST.app.loadStage(0));
      await page.keyboard.press('f');
      await page.waitForTimeout(500);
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
      await page.waitForTimeout(250);
      await page.keyboard.up('f');
      assert.equal(await page.evaluate(() => ST.state.scoped), false);
      await page.keyboard.press('q');
      assert.equal(await page.evaluate(() => ST.state.player.lean), -1);
      await page.keyboard.press('q');
      assert.equal(await page.evaluate(() => ST.state.player.lean), 0);
      await page.keyboard.down('q');
      await page.waitForTimeout(250);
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
      await page.waitForTimeout(100);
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
      assert.deepEqual(errors, [], `${file} has no runtime errors`);
      await page.close();
      console.log(`PASS ${file}: 3D, 10 lessons, desktop inputs, reset, timing, offline build, layout`);
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
