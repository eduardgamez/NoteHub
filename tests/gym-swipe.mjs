// Swiping a set to the left shows a delete button in the gap; only the button deletes (swipeRow.ts).
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5199', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5199'); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-tabs').waitFor();
  await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'gym', aiOpen: false }));
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Entrenamiento vacío').click(); await button('Añadir ejercicio').click();
  await page.getByLabel('Buscar ejercicios').fill('press de banca'); await page.locator('.gym-list-row').first().click();
  // The keyboard leaves before the sheet comes back down: what it covered has to be the sheet's already.
  const uncovered = await page.locator('.gym-backdrop').evaluate(async (backdrop) => {
    backdrop.style.setProperty('--keyboard-room', '320px');
    await Promise.all(backdrop.getAnimations({ subtree: true }).map((animation) => animation.finished));
    const sheet = backdrop.querySelector('.gym-sheet'), points = [innerHeight - 300, innerHeight - 5].map((y) => document.elementFromPoint(innerWidth / 2, y) === sheet);
    const moved = sheet.getBoundingClientRect().bottom;
    backdrop.style.removeProperty('--keyboard-room');
    return { points, lifted: Math.round(innerHeight - moved) };
  });
  if (uncovered.lifted !== 320 || uncovered.points.includes(false)) throw new Error(`The sheet left a gap behind the keyboard: ${JSON.stringify(uncovered)}`);
  await page.waitForTimeout(300);
  await page.locator('.gym-sheet-foot .gym-pill').click();
  const rows = page.locator('.gym-set:not(.gym-set-head)');
  await rows.nth(2).waitFor();
  await page.waitForTimeout(400);
  const touch = await page.context().newCDPSession(page);
  const send = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipe = async (index, by, vertical = 0, release = true) => {
    const box = await rows.nth(index).boundingBox(), x = by < 0 ? 300 : 120, y = box.y + box.height / 2;
    await send('touchStart', x, y);
    for (let step = 1; step <= 10; step++) { await send('touchMove', x + by * step / 10, y + vertical * step / 10); await page.waitForTimeout(12); }
    if (release) { await send('touchEnd'); await page.waitForTimeout(400); }
  };
  const left = async (index) => Math.round((await rows.nth(index).boundingBox()).x);
  const home = await left(0);

  await page.getByLabel('Peso serie 2', { exact: true }).fill('42');
  assert.equal(await button('Borrar serie 2').count(), 0);
  // The row follows the finger and stays open; nothing is deleted yet and no checkbox is pressed.
  await swipe(1, -60, 0, false); assert.ok(Math.abs(home - await left(1) - 54) < 8, `follows: ${home - await left(1)}`);
  await send('touchEnd'); await page.waitForTimeout(400);
  assert.equal(home - await left(1), 88); assert.equal(await rows.count(), 3);
  const action = await button('Borrar serie 2').boundingBox();
  assert.ok(action.width > 70 && action.x + action.width <= 393, JSON.stringify(action));
  await page.screenshot({ path: '/tmp/swipe.png' });
  // Tapping the row closes it without ticking the set; opening another one closes the first.
  const check = await page.getByRole('checkbox', { name: 'Completar serie 2', exact: true }).boundingBox();
  await page.touchscreen.tap(check.x + 15, check.y + 15); await page.waitForTimeout(400);
  assert.equal(await left(1), home); assert.equal(await page.locator('.gym-set.completed').count(), 0);
  await swipe(1, -120); await swipe(0, -120);
  assert.equal(await left(1), home); assert.equal(home - await left(0), 88);
  await swipe(0, 120); assert.equal(await left(0), home);
  // Short, vertical and rightward movements do nothing.
  await swipe(1, -20); await swipe(1, -30, 120); await swipe(1, 120);
  assert.equal(await left(1), home); assert.equal(await rows.count(), 3);
  // Only the button deletes, and only that set.
  await swipe(1, -120); await button('Borrar serie 2').tap(); await page.waitForTimeout(100);
  assert.equal(await rows.count(), 2);
  assert.equal(await page.locator('input[value="42"]').count(), 0); assert.equal(await left(1), home);
  // The set still works as usual, and its menu keeps the option for computers.
  await page.getByRole('checkbox', { name: 'Completar serie 1', exact: true }).tap(); assert.equal(await page.locator('.gym-set.completed').count(), 1);
  await button('Tipo de serie 2').tap(); await page.getByRole('menuitem', { name: 'Eliminar serie' }).tap(); assert.equal(await rows.count(), 1);
  console.log('Swipe to delete a set passed.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
