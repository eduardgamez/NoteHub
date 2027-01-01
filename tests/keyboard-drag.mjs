// With the keyboard open, dragging down near it puts only the keyboard away; near the top of a panel it closes the panel.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5231', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES' });
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: { codex: { connected: true } }, models: {} } }));
  for (let attempt = 0; ; attempt++) { try { await page.goto('http://127.0.0.1:5231'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  await page.locator('.app-frame').waitFor();
  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    while (!useWorkspace.getState().hydrated) await new Promise((resolve) => setTimeout(resolve, 50));
    useWorkspace.setState({ activeView: 'gym', aiOpen: false, workouts: [], routines: [{ id: 'a', name: 'Corta', exercises: [{ exerciseId: 'x-sentadilla', targetSets: 2, repRange: '8' }] }] });
    // A keyboard of 336 points while something is being written.
    const writing = () => document.activeElement?.matches('input, textarea');
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => window.innerHeight - (writing() ? 336 : 0) });
    for (const type of ['focusin', 'focusout']) document.addEventListener(type, () => setTimeout(() => window.visualViewport.dispatchEvent(new Event('resize'))));
  });
  const touch = await page.context().newCDPSession(page);
  const pull = async (y, distance, x = 60) => {
    const send = (type, at) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: at }] });
    await send('touchStart', y); for (let step = 1; step <= 10; step++) { await send('touchMove', y + distance * step / 10); await page.waitForTimeout(16); }
    await send('touchEnd'); await page.waitForTimeout(450);
  };
  const writing = () => page.evaluate(() => document.activeElement.matches('input, textarea'));
  /** Near the keyboard first, and then from its top, which closes it. */
  const check = async (name, panel, field, x) => {
    await page.waitForTimeout(400);
    await field.focus(); await page.waitForTimeout(350); assert.ok(await writing(), name);
    const top = (await panel.boundingBox()).y;
    await pull(490, 300, x); assert.equal(await writing(), false, `${name}: the keyboard goes`); assert.equal(await panel.count(), 1, `${name} stays`);
    assert.ok(Math.abs((await panel.boundingBox()).y - top) < 340); // A window sitting on the keyboard comes down with it.
    await field.focus(); await page.waitForTimeout(350);
    await pull((await panel.boundingBox()).y + 12, 300, x); assert.equal(await panel.count(), 0, `${name} closes from its top`);
    await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(300);
  };
  const edit = () => page.getByRole('button', { name: 'Editar Corta' }).tap();
  await edit(); await check('routine', page.locator('.gym-sheet'), page.getByLabel('Nombre de rutina'));
  await edit(); await page.waitForTimeout(400); await page.getByRole('button', { name: 'Añadir ejercicio', exact: true }).tap();
  await check('picker', page.getByRole('dialog', { name: 'Añadir ejercicios' }), page.getByRole('dialog', { name: 'Añadir ejercicios' }).locator('input').first());
  await page.getByRole('button', { name: 'Cerrar rutina' }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Empezar rutina Corta' }).tap();
  await check('workout', page.locator('.workout-sheet'), page.locator('.workout-sheet .gym-set input').first());
  await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ aiOpen: true }));
  await check('chat', page.locator('.ai-panel'), page.locator('.ai-composer textarea'));
  await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'calendar' })); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^(Crear|Nuevo|Añadir)/ }).first().tap();
  await check('calendar', page.locator('.reminder-popover'), page.locator('.reminder-popover textarea').first(), 270);
  assert.deepEqual(errors, []);
  console.log('Keyboard drag passed: routine, picker, workout, chat and calendar.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
