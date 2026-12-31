// Tapping an exercise title in a workout opens its detail; going back leaves the workout as it was.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5203', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES' });
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) { try { await page.goto('http://127.0.0.1:5203'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  await page.locator('.app-frame').waitFor();
  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts'), { useGymDraft } = await import('/src/gym/draft.ts');
    const log = (exerciseId, completed) => ({ exerciseId, sets: [0, 1, 2, 3].map((index) => ({ id: `${exerciseId}-${completed}-${index}`, weight: 50, reps: 8, completed })) });
    const ids = ['x-press-de-banca', 'x-dominadas', 'x-sentadilla', 'x-hip-thrust'];
    useWorkspace.setState({ activeView: 'gym', aiOpen: false, workouts: [{ id: 'old', title: 'Antiguo', startedAt: '2026-01-05T17:00:00.000Z', endedAt: '2026-01-05T18:00:00.000Z', exercises: ids.map((id) => log(id, true)) }] });
    useGymDraft.getState().setWorkout({ id: 'w', title: 'Torso', startedAt: new Date().toISOString(), exercises: ids.map((id) => log(id, false)) });
    useGymDraft.getState().rest(90);
  });
  const scroll = () => page.locator('.workout-body:not([data-picture]) .page').evaluate((element) => Math.round(element.scrollTop));
  const seconds = async (locator) => { const [minutes, rest] = (await locator.innerText()).split(':').map(Number); return minutes * 60 + rest; };
  const back = page.getByRole('button', { name: 'Volver al entrenamiento' });
  const visit = async (shot) => {
    const section = page.locator('.gym-exercise').nth(2);
    await section.getByLabel('Peso serie 2', { exact: true }).fill('72.5');
    await section.getByLabel('Notas del ejercicio').fill('Bajar más');
    await section.locator('.gym-exercise-name').scrollIntoViewIfNeeded();
    const at = await scroll(); assert.ok(at > 100, `scrolled: ${at}`);
    await section.locator('.gym-exercise-name').tap();
    await page.getByRole('heading', { name: 'Sentadilla', exact: true }).waitFor();
    assert.equal(await scroll(), 0);
    await page.getByText('Músculos directos').waitFor();
    await page.locator('[data-picture]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.gym-exercise').first().isVisible(), false);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(shots, shot) });
    // The way back stays at hand at the end of the page.
    await page.locator('.workout-body:not([data-picture]) .page').evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await back.tap();
    assert.equal(await scroll(), at);
    await page.locator('[data-picture]').waitFor({ state: 'detached' });
    assert.equal(await section.getByLabel('Peso serie 2', { exact: true }).inputValue(), '72.5');
    assert.equal(await section.getByLabel('Notas del ejercicio').inputValue(), 'Bajar más');
    // The clock still opens the rest. A finished workout has none, only the way to remove the exercise.
    const clock = section.getByRole('button', { name: 'Descanso', exact: true });
    if (!await clock.count()) { await section.getByRole('button', { name: /^Quitar/ }).waitFor(); return; }
    await clock.tap();
    assert.equal(await back.count(), 0);
    assert.equal(await section.locator('.gym-actions').count(), 1);
    await clock.tap();
  };

  // Swiping to the right goes back too; a short or vertical drag does not.
  const touch = await page.context().newCDPSession(page);
  const drag = async (dx, dy, shot) => {
    const send = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await send('touchStart', 120, 500);
    for (let step = 1; step <= 8; step++) { await send('touchMove', 120 + dx * step / 8, 500 + dy * step / 8); await page.waitForTimeout(30); }
    if (shot) await page.screenshot({ path: join(shots, shot) });
    await send('touchEnd'); await page.waitForTimeout(350);
    assert.equal(await page.locator('[data-picture]').count(), 0);
  };
  const swipe = async (shot) => {
    const at = await scroll();
    await page.locator('.gym-exercise-name').nth(2).tap(); await back.waitFor(); await page.waitForTimeout(350);
    await drag(50, 0); assert.equal(await back.count(), 1, 'short drag stays');
    await drag(20, -200); assert.equal(await back.count(), 1, 'scrolling stays');
    await drag(220, 0, shot); assert.equal(await back.count(), 0, 'swipe goes back');
    assert.equal(await scroll(), at);
  };

  const time = page.getByLabel('Duración', { exact: true }), rest = page.getByRole('timer', { name: 'Descanso', exact: true }).locator('strong');
  await time.waitFor();
  const before = [await seconds(time), await seconds(rest)];
  await visit('gym-peek-session.png');
  assert.ok(await seconds(time) > before[0] && await seconds(rest) < before[1], 'clocks go on');
  await swipe('gym-swipe-back.png');
  // The workout is a panel that leaves the top free. Only a real drag down from its top or its header leaves it, and it goes on.
  const sheet = page.locator('.workout-sheet'), list = page.locator('.workout-body .page');
  assert.ok((await sheet.boundingBox()).y >= 50);
  const pull = async (y, dy, shot) => {
    const send = (type, at) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y: at }] });
    await send('touchStart', y);
    for (let step = 1; step <= 8; step++) { await send('touchMove', y + dy * step / 8); await page.waitForTimeout(30); }
    if (shot) await page.screenshot({ path: join(shots, shot) });
    await send('touchEnd'); await page.waitForTimeout(400);
  };
  await list.evaluate((element) => { element.scrollTop = 300; });
  await pull(400, 250); assert.equal(await sheet.count(), 1, 'scrolling the list stays');
  await list.evaluate((element) => { element.scrollTop = 0; });
  await page.screenshot({ path: join(shots, 'workout-sheet.png') });
  await pull(400, 90); assert.equal(await sheet.count(), 1, 'a flick on the list stays');
  assert.ok((await sheet.boundingBox()).y < 70, 'and goes back up');
  await pull(95, 300, 'workout-drag.png'); assert.equal(await sheet.count(), 0, 'dragging the header leaves');
  assert.ok(await page.evaluate(() => localStorage.getItem('notehub-gym-draft-v1')), 'the workout goes on');
  await page.locator('.app-dock-workout').tap(); await sheet.waitFor(); await page.waitForTimeout(350);
  await page.getByRole('button', { name: 'Minimizar entrenamiento' }).tap(); await sheet.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Ejercicios', exact: true }).tap();
  await page.locator('.gym-list-row').nth(3).tap(); await page.waitForTimeout(350);
  await drag(220, 0); await page.locator('.gym-list-row').nth(3).waitFor();
  await page.getByRole('button', { name: 'Historial', exact: true }).tap();
  await page.locator('#workout-old').tap();
  await page.getByLabel('Fecha y hora').waitFor();
  await visit('gym-peek-finished.png');
  await swipe();
  await page.getByRole('button', { name: 'Guardar', exact: true }).tap();
  const saved = await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().workouts[0].exercises[2]);
  assert.equal(saved.sets[1].weight, 72.5); assert.equal(saved.notes, 'Bajar más');
  assert.deepEqual(errors, []);
  console.log('Exercise detail from a workout passed.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
