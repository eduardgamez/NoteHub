// Holding an event or a reminder: its menu, and moving it by dragging.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore' });
const shots = process.env.SHOTS;
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date('2026-10-14T10:20:00+02:00'));
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5197'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-frame').waitFor();
  const seed = () => page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const at = (day, hour, minute = 0) => new Date(2026, 9, day, hour, minute).toISOString();
    const event = (id, title, day, from, to, color, checklist = []) => ({ id, title, start: at(day, from), end: at(day, to), color, checklist });
    const task = (id, title, due) => ({ id, title, due, reminder: true, done: false, checklist: [] });
    useWorkspace.setState({ activeView: 'calendar', aiOpen: false,
      calendarEvents: [event('e1', 'Clase de Física', 14, 9, 11, 'blue', [{ id: 'a', text: 'Llevar calculadora', done: true }, { id: 'b', text: 'Repasar el tema 3', done: false }]), event('e2', 'Comida con Ana', 14, 13, 14, 'amber'), event('e3', 'Estudiar', 15, 10, 12, 'purple'), event('e4', 'Gimnasio', 16, 11, 12, 'green')],
      tasks: [task('r1', 'Llamar al banco', at(14, 12)), task('r2', 'Entregar práctica', at(15, 11)), task('r3', 'Regar', '2026-10-14')] });
  });
  await seed();
  const read = (id) => page.evaluate(async (id) => { const state = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); const event = state.calendarEvents.find((item) => item.id === id), due = state.tasks.find((item) => item.id === id)?.due; const text = (value) => value?.length === 10 ? value : value && new Date(value).toLocaleString('sv'); return event ? [text(event.start), text(event.end)] : text(due); }, id);
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const centre = async (locator) => { const box = await locator.boundingBox(); return [box.x + Math.min(box.width / 2, 120), box.y + Math.min(box.height / 2, 24)]; };
  const hold = async (locator) => { const point = await centre(locator); await touch('touchStart', ...point); await page.waitForTimeout(520); return point; };
  const drag = async (locator, [toX, toY], shot) => {
    const [x, y] = await hold(locator);
    for (let step = 1; step <= 8; step++) { await touch('touchMove', x + (toX - x) * step / 8, y + (toY - y) * step / 8); await page.waitForTimeout(16); }
    if (shots && shot) await page.screenshot({ path: `${shots}/${shot}.png` });
    await touch('touchEnd');
    await page.locator('.calendar-ghost').waitFor({ state: 'detached' });
  };
  const shoot = (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
  const mode = (name) => page.getByRole('button', { name, exact: true }).click();

  // Day: lifting the finger leaves the menu open, without the editor.
  await mode('Día');
  await shoot('dia');
  // An event starts and ends at its own height among the hours, which are all the same.
  await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); const at = (hour, minute) => new Date(2026, 9, 14, hour, minute).toISOString(); useWorkspace.setState((state) => ({ calendarEvents: [...state.calendarEvents, { id: 'exact', title: 'Exacto', start: at(12, 37), end: at(13, 37), color: 'green', checklist: [] }, { id: 'brief', title: 'Breve', start: at(15, 0), end: at(15, 30), color: 'green' }] })); });
  await page.locator('[data-cal="event:exact"]').waitFor();
  const scale = await page.evaluate(() => { const y = (hour) => document.querySelector(`[data-hour="${hour}"]`).getBoundingClientRect().top, box = document.querySelector('[data-cal="event:exact"]').getBoundingClientRect(), hours = (value) => (value - y(0)) / (y(24) - y(0)) * 24; return { from: hours(box.top), to: hours(box.bottom), step: y(13) - y(12) }; });
  assert.ok(Math.abs(scale.from - (12 + 37 / 60)) < .03 && Math.abs(scale.to - (13 + 37 / 60)) < .03 && Math.abs(scale.step - 46) < .5, JSON.stringify(scale));
  await shoot('dia-exacto');
  // The task list opens over the next hours without pushing them.
  const five = () => page.locator('[data-hour="15"]').evaluate((element) => element.offsetTop);
  const still = await five();
  await page.getByRole('button', { name: /^Clase de Física: / }).tap();
  await page.getByRole('checkbox', { name: 'Repasar el tema 3' }).tap();
  assert.equal(await page.getByRole('checkbox', { name: 'Repasar el tema 3' }).getAttribute('aria-checked'), 'true');
  assert.equal(await five(), still);
  await shoot('tareas');
  await page.locator('[data-hour="7"]').tap({ position: { x: 200, y: 20 } });
  assert.equal(await page.locator('.agenda-drop').count(), 0);
  await seed();
  const exam = page.locator('[data-cal="event:e2"]');
  await hold(exam); await touch('touchEnd'); await page.waitForTimeout(120);
  assert.equal(await page.getByRole('menuitem').count(), 2);
  assert.equal(await page.getByRole('dialog').count(), 0);
  await shoot('menu');
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  await page.getByRole('dialog', { name: 'Editar evento' }).waitFor();
  await page.getByRole('button', { name: 'Cerrar evento' }).click();
  await page.locator('.reminder-popover').waitFor({ state: 'detached' });

  // With the menu open: «Arrastra para mover», and what it belongs to, drag without holding again.
  await page.locator('.agenda-hours').evaluate((element) => { element.scrollTop += 200; });
  const slide = async ([x, y], [toX, toY]) => { await touch('touchStart', x, y); for (let step = 1; step <= 8; step++) { await touch('touchMove', x + (toX - x) * step / 8, y + (toY - y) * step / 8); await page.waitForTimeout(16); } await touch('touchEnd'); await page.locator('.calendar-ghost').waitFor({ state: 'detached' }); };
  await hold(exam); await touch('touchEnd');
  const three = await page.locator('[data-hour="15"]').boundingBox();
  await slide(await centre(page.locator('.calendar-menu-move')), [200, three.y + 20]);
  assert.deepEqual(await read('e2'), ['2026-10-14 15:00:00', '2026-10-14 16:00:00']);
  assert.equal(await page.getByRole('menu').count(), 0);
  const [px, py] = await hold(exam); await touch('touchEnd');
  await slide([px, py], [px, py - 46]);
  assert.deepEqual(await read('e2'), ['2026-10-14 14:00:00', '2026-10-14 15:00:00']);
  assert.equal(await page.getByRole('dialog').count(), 0);

  // Dragging to another day of the strip keeps the time.
  await drag(page.locator('[data-cal="task:r1"]'), await centre(page.locator('.week-strip button').nth(4)), 'arrastrar-dia');
  assert.equal(await read('r1'), '2026-10-16 12:00:00');

  // Week: an event by two hours, and a reminder to the row of the whole day.
  await seed(); await mode('Semana'); await page.waitForTimeout(100);
  await shoot('semana');
  // The arrow of tasks is in the week too, for events and reminders.
  await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); useWorkspace.setState((state) => ({ tasks: state.tasks.map((task) => ({ ...task, checklist: [{ id: 'x', text: `Paso de ${task.title}`, done: false }] })) })); });
  for (const [name, item] of [['Clase de Física', 'Repasar el tema 3'], ['Entregar práctica', 'Paso de Entregar práctica'], ['Regar', 'Paso de Regar']]) {
    await page.getByRole('button', { name: new RegExp(`^${name}: `) }).tap();
    const box = page.getByRole('checkbox', { name: item });
    await box.tap();
    assert.equal(await box.getAttribute('aria-checked'), 'true');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await shoot(`tareas-${name.split(' ')[0]}`);
  }
  await seed();
  const [ex, ey] = await centre(page.locator('[data-cal="event:e3"]'));
  await drag(page.locator('[data-cal="event:e3"]'), [ex, ey + 116], 'arrastrar-semana');
  assert.deepEqual(await read('e3'), ['2026-10-15 12:00:00', '2026-10-15 14:00:00']);
  await drag(page.locator('[data-cal="task:r2"]'), await centre(page.locator('.calendar-prehour-day').nth(3)));
  assert.equal(await read('r2'), '2026-10-15');

  // A quick swipe still scrolls and moves nothing.
  const scrolled = await page.locator('.week-calendar').evaluate((element) => element.scrollTop);
  const [sx, sy] = await centre(page.locator('[data-cal="event:e3"]'));
  await touch('touchStart', sx, sy); for (let step = 1; step <= 8; step++) await touch('touchMove', sx, sy - step * 15); await touch('touchEnd');
  await page.waitForTimeout(200);
  assert.notEqual(await page.locator('.week-calendar').evaluate((element) => element.scrollTop), scrolled);
  assert.deepEqual(await read('e3'), ['2026-10-15 12:00:00', '2026-10-15 14:00:00']);

  await seed(); await mode('Mes'); await shoot('mes');
  await drag(page.locator('[data-cal="event:e1"]'), await centre(page.locator('.month-day').nth(24)));
  assert.equal((await read('e1'))[0], '2026-10-22 09:00:00');

  // Two fingers make the hours taller, with the time between them still under them; the size is kept.
  await seed();
  const pinch = async (y, from, to) => { const points = (gap) => [{ x: 200, y: y - gap / 2, id: 1 }, { x: 200, y: y + gap / 2, id: 2 }]; const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints }); await send('touchStart', points(from)); for (let step = 1; step <= 6; step++) { await send('touchMove', points(from + (to - from) * step / 6)); await page.waitForTimeout(20); } await send('touchEnd', []); await page.waitForTimeout(60); };
  for (const [name, grid, normal] of [['Día', '.agenda-grid', 46], ['Semana', '.time-column', 58]]) {
    await mode(name); await page.waitForTimeout(150);
    const state = () => page.locator(grid).evaluate((element) => { const box = element.getBoundingClientRect(), hours = element.querySelectorAll('[data-hour]').length; return { hour: box.height / (hours === 25 ? 24 : hours), at: (450 - box.top) / box.height }; });
    const before = await state();
    await pinch(450, 100, 260);
    const after = await state();
    assert.ok(Math.abs(before.hour - normal) < 1 && Math.abs(after.hour / normal - 2.6) < .1 && Math.abs(before.at - after.at) < .01, JSON.stringify({ name, before, after }));
    assert.equal(await page.getByRole('menu').count() + await page.getByRole('dialog').count(), 0);
    await shoot(`zoom-${name}`);
    await pinch(450, 260, 100);
    // Far away, titles are the last thing left.
    await pinch(450, 300, 100);
    const boxes = await page.locator('.calendar-event').evaluateAll((all) => all.map((box) => { const outer = box.getBoundingClientRect(), title = box.querySelector('strong').getBoundingClientRect(), hour = box.querySelector('span').getBoundingClientRect(); const alone = hour.top >= outer.bottom || hour.left >= outer.right; return { middle: !alone || Math.abs((title.top + title.bottom - outer.top - outer.bottom) / 2) < 2, title: title.height >= 16 && title.bottom <= outer.bottom + 1, hour: hour.top >= outer.bottom || hour.left >= outer.right || (hour.bottom <= outer.bottom + 1 && hour.right <= outer.right) }; }));
    assert.ok(boxes.length && boxes.every((box) => box.title && box.hour && box.middle), JSON.stringify({ name, boxes }));
    await shoot(`lejos-${name}`);
    await pinch(450, 100, 200);
  }

  // With a mouse: dragging without waiting, and the right button.
  await seed();
  await page.setViewportSize({ width: 1280, height: 860 }); await mode('Semana'); await page.waitForTimeout(150);
  await shoot('semana-ordenador');
  const [mx, my] = await centre(page.locator('[data-cal="event:e4"]')), column = await page.locator('.day-column').nth(5).boundingBox();
  await page.mouse.move(mx, my); await page.mouse.down(); await page.mouse.move(column.x + 60, my, { steps: 5 }); await page.mouse.up();
  assert.equal((await read('e4'))[0], '2026-10-17 11:00:00');
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.locator('[data-cal="event:e4"]').click({ button: 'right' });
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('menuitem', { name: 'Eliminar' }).click();
  assert.equal(await page.locator('[data-cal="event:e4"]').count(), 0);
  await mode('Mes'); await shoot('mes-ordenador');
  console.log('Calendar hold menu, true size, zoom, touch and mouse dragging passed.');
} finally {
  await browser?.close(); server.kill('SIGTERM');
}
