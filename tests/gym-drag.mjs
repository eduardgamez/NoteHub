// The exercises of a routine and of a workout are dragged by their six dots, with a second finger scrolling; a routine is swiped away.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5221', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES' });
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  let accept = false; const asked = []; page.on('dialog', (dialog) => { asked.push(dialog.message()); void (accept ? dialog.accept() : dialog.dismiss()); });
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) { try { await page.goto('http://127.0.0.1:5221'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  await page.locator('.app-frame').waitFor();
  const ids = ['x-press-de-banca', 'x-dominadas', 'x-sentadilla', 'x-press-de-banca', 'x-hip-thrust', 'x-peso-muerto', 'x-press-militar', 'x-curl-con-barra', 'x-plancha', 'x-face-pull', 'mine', 'x-crunch', 'x-remo-con-barra', 'x-curl-martillo', 'x-prensa-de-piernas', 'x-flexiones'];
  await page.evaluate(async (ids) => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    while (!useWorkspace.getState().hydrated) await new Promise((resolve) => setTimeout(resolve, 50));
    useWorkspace.setState({ activeView: 'gym', aiOpen: false, workouts: [], exercises: [{ id: 'mine', name: 'Mío', category: 'Otro', equipment: 'Otro' }], routines: [
      { id: 'long', name: 'Larga', exercises: ids.map((exerciseId, index) => ({ exerciseId, targetSets: index + 1, repRange: '8' })) },
      { id: 'short', name: 'Corta', exercises: [{ exerciseId: 'mine', targetSets: 3, repRange: '8' }, { exerciseId: 'x-sentadilla', targetSets: 2, repRange: '8', restSeconds: 90 }, { exerciseId: 'mine', targetSets: 1, repRange: '8' }] }] });
  }, ids);
  const touch = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
  const middle = async (locator) => { const box = await locator.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

  // Small pictures instead of the names, in one line that slides without moving the row or the tab.
  const figures = page.locator('.gym-routine-figures');
  await figures.first().waitFor(); await page.waitForTimeout(500);
  assert.equal(await figures.first().locator('> .gym-figure').count(), ids.length);
  assert.equal(await page.locator('.gym-row-open small').nth(1).innerText(), '6 series');
  const line = await middle(figures.first()), slid = () => figures.first().evaluate((element) => element.scrollLeft);
  const slide = async (dx) => { await send('touchStart', { x: line.x, y: line.y }); for (let step = 1; step <= 10; step++) { await send('touchMove', { x: line.x + dx * step / 10, y: line.y }); await page.waitForTimeout(16); } await send('touchEnd'); await page.waitForTimeout(500); };
  await slide(-100); assert.ok(await slid() > 60, `slid ${await slid()}`); assert.equal(await page.locator('[data-swiped]').count(), 0);
  await page.screenshot({ path: join(shots, 'rutinas-bolas-deslizadas.png') });
  await slide(120); await slide(120); assert.equal(await slid(), 0);
  assert.equal(await page.locator('.project-workspace').getAttribute('data-view'), 'gym');
  await figures.nth(1).tap(); await page.getByRole('dialog', { name: 'Editar rutina' }).waitFor();
  await page.getByRole('button', { name: 'Cerrar rutina' }).tap(); await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, 'rutinas-bolas.png') });

  // The routine: the row follows the finger, the others make room, and nothing changes until it is let go.
  await page.getByRole('button', { name: 'Editar Larga' }).tap(); await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.activeElement.matches('input, textarea')), false, 'nothing is being written on opening it');
  const body = page.locator('.gym-sheet-body'), grips = body.locator('.gym-grip'), sets = () => body.getByLabel('Series objetivo').evaluateAll((items) => items.map((item) => Number(item.value)));
  const first = await middle(grips.nth(0));
  await send('touchStart', { ...first, id: 0 });
  for (let step = 1; step <= 10; step++) { await send('touchMove', { x: first.x, y: first.y + 11 * step, id: 0 }); await page.waitForTimeout(16); }
  await page.waitForTimeout(250);
  assert.ok(Math.abs((await middle(grips.nth(0))).y - first.y - 110) < 3, 'follows the finger');
  assert.ok((await middle(grips.nth(1))).y < first.y + 5, 'the next one takes its place');
  assert.equal((await sets())[0], 1);
  await page.screenshot({ path: join(shots, 'rutina-arrastrar.png') });
  // The second finger scrolls and the row stays under the first.
  const held = { x: first.x, y: first.y + 110, id: 0 };
  await send('touchStart', held, { x: 150, y: 600, id: 1 });
  for (let step = 1; step <= 10; step++) { await send('touchMove', held, { x: 150, y: 600 - 20 * step, id: 1 }); await page.waitForTimeout(16); }
  await page.waitForTimeout(100);
  assert.ok(Math.abs(await body.evaluate((element) => element.scrollTop) - 200) < 25, `scrolled ${await body.evaluate((element) => element.scrollTop)}`);
  assert.ok(Math.abs((await middle(grips.nth(0))).y - held.y) < 3, 'held while scrolling');
  await send('touchEnd', held); await send('touchEnd'); await page.waitForTimeout(400);
  const moved = await sets(); assert.ok(moved.indexOf(1) >= 5, moved.join()); assert.deepEqual([...moved].sort((a, b) => a - b), ids.map((_, index) => index + 1));
  // One finger is enough: near the edge the list scrolls by itself, up to its end.
  await body.evaluate((element) => { element.scrollTop = 0; });
  const again = await middle(grips.nth(0)), low = await body.evaluate((element) => element.getBoundingClientRect().bottom) - 12;
  await send('touchStart', { ...again, id: 0 }); await send('touchMove', { x: again.x, y: low, id: 0 }); await page.waitForTimeout(1500);
  await send('touchEnd'); await page.waitForTimeout(400);
  assert.equal((await sets()).at(-1), 2);
  // The name opens the exercise over the routine, and the arrow or a swipe goes back to it as it was.
  {
  const order = await sets(), place = await body.first().evaluate((element) => element.scrollTop), detail = page.locator('.routine-body:not([data-picture]) > .gym-peek');
  const settled = () => page.locator('[data-picture]').waitFor({ state: 'detached' });
  const name = body.first().locator('.gym-routine-name').last();
  await name.tap(); await page.waitForTimeout(80); await page.screenshot({ path: join(shots, 'rutina-ejercicio-entra.png') });
  await settled(); await detail.waitFor(); await page.screenshot({ path: join(shots, 'rutina-ejercicio.png') });
  await page.getByRole('button', { name: 'Volver a la rutina' }).tap(); await settled(); assert.equal(await detail.count(), 0);
  await name.tap(); await settled();
  const across = async (dx) => { await send('touchStart', { x: 80, y: 500 }); for (let step = 1; step <= 10; step++) { await send('touchMove', { x: 80 + dx * step / 10, y: 500 }); await page.waitForTimeout(16); } await page.screenshot({ path: join(shots, 'rutina-ejercicio-dedo.png') }); await send('touchEnd'); await settled(); };
  await across(50); assert.equal(await detail.count(), 1, 'a short swipe stays');
  await across(240); assert.equal(await detail.count(), 0);
  assert.deepEqual([await sets(), await body.evaluate((element) => element.scrollTop)], [order, place]);
  }
  // The clock folds and unfolds the rest, where the exercise can also be removed.
  const clocks = body.getByRole('button', { name: 'Descanso', exact: true });
  await clocks.last().tap(); await body.getByLabel('Descanso del ejercicio').selectOption('90');
  await page.waitForTimeout(400); await page.screenshot({ path: join(shots, 'rutina-descanso.png') });
  await clocks.last().tap(); assert.equal(await body.getByLabel('Descanso del ejercicio').count(), 0);
  await clocks.first().tap(); await body.getByRole('button', { name: 'Quitar', exact: true }).tap(); assert.equal((await sets()).length, ids.length - 1);
  await page.getByRole('button', { name: 'Guardar', exact: true }).tap(); await page.waitForTimeout(500);
  const routine = (id) => page.evaluate(async (id) => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().routines.find((item) => item.id === id), id);
  assert.deepEqual([(await routine('long')).exercises.at(-1)].map((item) => [item.targetSets, item.restSeconds]), [[2, 90]]);

  // Swiping a routine shows its button; it asks first, and never changes tab.
  const row = page.locator('.gym-row').first(), at = { y: (await row.boundingBox()).y + 24 };
  const swipe = async () => { await send('touchStart', { x: 250, y: at.y }); for (let step = 1; step <= 10; step++) { await send('touchMove', { x: 250 - 13 * step, y: at.y }); await page.waitForTimeout(16); } await send('touchEnd'); await page.waitForTimeout(400); };
  await swipe();
  assert.equal(await page.locator('.project-workspace').getAttribute('data-view'), 'gym');
  await page.screenshot({ path: join(shots, 'rutina-borrar.png') });
  await page.getByRole('button', { name: 'Borrar Larga' }).tap(); assert.equal(asked.length, 1); assert.ok(await routine('long'));
  accept = true;
  await page.getByRole('button', { name: 'Borrar Larga' }).tap(); await page.waitForTimeout(400); assert.equal(await routine('long'), undefined);

  // Pulling down closes a window that came from the bottom; with changes it asks, and stays if they are kept.
  const pull = async (x, y, distance = 330) => { await send('touchStart', { x, y }); for (let step = 1; step <= 10; step++) { await send('touchMove', { x, y: y + distance / 10 * step }); await page.waitForTimeout(16); } await send('touchEnd'); await page.waitForTimeout(500); };
  const sheet = page.locator('.gym-sheet'), edit = async () => { await page.getByRole('button', { name: 'Editar Corta' }).tap(); await page.waitForTimeout(400); };
  const before = asked.length; accept = false;
  await edit(); const top = (await sheet.boundingBox()).y;
  await page.screenshot({ path: join(shots, 'rutina-panel.png') });
  await pull(150, top + 45); assert.equal(await sheet.count(), 0, 'by its name');
  await edit(); await pull(120, top + 150); assert.equal(await sheet.count(), 0, 'by its list');
  await edit(); await pull(150, top + 45, 40); assert.equal(await sheet.count(), 1, 'a short pull');
  await pull(...Object.values(await middle(grips.nth(0))), 200); assert.equal(await sheet.count(), 1, 'the six dots');
  assert.equal(asked.length, before);
  await pull(150, top + 45); assert.equal(asked.length, before + 1); assert.equal(await sheet.count(), 1, 'changes kept');
  assert.ok(Math.abs((await sheet.boundingBox()).y - top) < 1, 'back in its place');
  await page.getByRole('button', { name: 'Añadir ejercicio', exact: true }).tap(); await page.waitForTimeout(400); assert.equal(await sheet.count(), 2);
  await pull(150, top + 20); assert.equal(await sheet.count(), 1, 'only the one above');
  accept = true; await pull(150, top + 45); assert.equal(await sheet.count(), 0, 'changes discarded');

  // The calendar's windows too.
  await page.evaluate(async () => {
    const at = new Date(); at.setHours(12, 0, 0, 0);
    (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'calendar', calendarEvents: [{ id: 'e', title: 'Cita', start: at.toISOString(), end: new Date(at.getTime() + 36e5).toISOString(), color: 'blue' }] });
  });
  await page.waitForTimeout(500); accept = false;
  const popover = page.locator('.reminder-popover'), asks = asked.length;
  const open = async () => { await page.locator('.calendar-event, .agenda-slot button').filter({ hasText: 'Cita' }).first().tap(); await page.waitForTimeout(400); return (await popover.boundingBox()).y; };
  await pull(100, await open() + 12); assert.equal(await popover.count(), 0); assert.equal(asked.length, asks);
  const y = await open(); await page.screenshot({ path: join(shots, 'evento-panel.png') });
  // Closing keeps what was written, however it is closed.
  const title = () => page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().calendarEvents[0].title);
  const name = popover.getByLabel('Título del evento');
  await name.fill('Cita dos'); await pull(100, y + 12); assert.equal(await popover.count(), 0); assert.equal(await title(), 'Cita dos');
  await open(); await name.fill('Cita tres'); await page.getByRole('button', { name: 'Cerrar evento' }).tap(); await page.waitForTimeout(400); assert.equal(await title(), 'Cita tres');
  await open(); await name.fill('Cita cuatro'); await page.touchscreen.tap(200, 60); await page.waitForTimeout(400); assert.equal(await popover.count(), 0); assert.equal(await title(), 'Cita cuatro');
  assert.equal(asked.length, asks);
  // Without a title it cannot be saved: it asks, and stays.
  const last = await open(); await name.fill(''); await page.touchscreen.tap(200, 60); await page.waitForTimeout(500);
  assert.equal(await popover.count(), 1); assert.equal(asked.length, asks + 1);
  accept = true; await pull(100, last + 12); assert.equal(await popover.count(), 0); assert.equal(await title(), 'Cita cuatro');
  await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'gym' })); await page.waitForTimeout(500);

  // The same in a workout, where exercises are taller.
  await page.getByRole('button', { name: 'Empezar rutina Corta' }).tap(); await page.waitForTimeout(500);
  const cards = page.locator('.gym-exercise'), from = await middle(cards.nth(0).locator('.gym-grip'));
  await send('touchStart', { ...from, id: 0 });
  for (let step = 1; step <= 10; step++) { await send('touchMove', { x: from.x, y: from.y + 14 * step, id: 0 }); await page.waitForTimeout(16); }
  await page.waitForTimeout(250); await page.screenshot({ path: join(shots, 'entreno-arrastrar.png') });
  await send('touchEnd'); await page.waitForTimeout(400);
  const draft = () => page.evaluate(async () => (await import('/src/gym/draft.ts')).useGymDraft.getState().workout.exercises.map((log) => log.sets.length));
  assert.deepEqual(await draft(), [2, 3, 1]);
  await page.screenshot({ path: join(shots, 'entreno-tarjetas.png') });
  assert.deepEqual(errors, []);
  console.log('Gym drag passed: pictures, dragging, second finger, edges, rest, swipe to delete and workout.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
