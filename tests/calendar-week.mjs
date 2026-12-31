// Events that coincide or go past midnight, the month's "more", and text saved while it is being written.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5232', '--strictPort'], { stdio: 'ignore' });
const shots = process.env.SHOTS;
let browser;
try {
  browser = await chromium.launch();
  const open = async (options) => {
    const page = await (await browser.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid', ...options })).newPage();
    page.setDefaultTimeout(8000);
    await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
    for (let attempt = 0; ; attempt++) {
      try { await page.goto('http://127.0.0.1:5232'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
    }
    await page.locator('.app-frame').waitFor();
    return page;
  };
  const seedCalendar = async (page) => {
    await page.clock.setFixedTime(new Date('2026-10-14T10:20:00+02:00'));
    await page.reload(); await page.locator('.app-frame').waitFor();
    await page.evaluate(async () => {
      const { useWorkspace } = await import('/src/store/useWorkspace.ts');
      const event = (id, title, day, from, last, to, color = 'green') => ({ id, title, start: new Date(2026, 9, day, from).toISOString(), end: new Date(2026, 9, last, to).toISOString(), color, checklist: [] });
      useWorkspace.setState({ activeView: 'calendar', aiOpen: false, tasks: [], calendarEvents: [event('a', 'Clase de Física', 14, 9, 14, 11, 'blue'), event('b', 'Dentista', 14, 10, 14, 12, 'amber'),
        event('x', 'Reunión', 14, 13, 14, 16, 'blue'), event('y', 'Comida', 14, 14, 14, 16, 'purple'), event('z', 'Llamada', 14, 14, 14, 17), event('n', 'Viaje nocturno', 14, 22, 15, 8, 'purple')] });
    });
  };
  const box = (page, id, index = 0) => page.locator(`[data-cal="event:${id}"]`).nth(index).boundingBox();
  const dates = (page, id) => page.evaluate(async (id) => { const event = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().calendarEvents.find((item) => item.id === id); return [event.start, event.end].map((value) => new Date(value).toLocaleString('sv').slice(0, 16)); }, id);

  const desktop = await open({ viewport: { width: 1280, height: 850 } });
  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  for (const [page, name] of [[desktop, 'ordenador'], [phone, 'iphone']]) {
    await seedCalendar(page);
    await page.getByRole('button', { name: 'Semana', exact: true }).click();
    await page.waitForTimeout(400);
    const [a, b, x, y, z] = [await box(page, 'a'), await box(page, 'b'), await box(page, 'x'), await box(page, 'y'), await box(page, 'z')];
    assert.ok(a.x + a.width <= b.x + 1 && Math.abs(a.width - b.width) < 1, 'two share the width');
    assert.ok(y.x - x.x > 18 && z.x - y.x > 18 && y.x < x.x + x.width, `three go in steps: ${[x.x, y.x, z.x]}`);
    assert.equal(await page.locator('[data-cal="event:n"]').count(), 2);
    const night = await box(page, 'n'), morning = await box(page, 'n', 1);
    assert.ok(morning.x > night.x + 50 && morning.y < night.y);
    if (shots) await page.screenshot({ path: `${shots}/semana-${name}.png` });
    // Any of them opens by its visible edge.
    await page.mouse.click(x.x + 8, y.y + 40);
    assert.equal(await page.getByLabel('Título del evento').inputValue(), 'Reunión');
    await page.keyboard.press('Escape');
  }
  // Moved by its second part, the whole event goes along.
  await desktop.locator('.week-calendar').evaluate((element) => { element.scrollTop = 0; });
  const from = await box(desktop, 'n', 1), column = await desktop.locator('.day-column').nth(4).boundingBox();
  await desktop.mouse.move(from.x + 30, from.y + 60); await desktop.mouse.down();
  await desktop.mouse.move(column.x + 30, from.y + 40, { steps: 5 }); await desktop.mouse.move(column.x + 30, from.y + 60, { steps: 5 }); await desktop.mouse.up();
  assert.deepEqual(await dates(desktop, 'n'), ['2026-10-15 22:00', '2026-10-16 08:00']);
  await desktop.getByRole('button', { name: 'Mes', exact: true }).click();
  await desktop.waitForTimeout(400);
  if (shots) await desktop.screenshot({ path: `${shots}/mes.png` });
  await desktop.getByRole('button', { name: 'Ver los 5 eventos del día' }).click();
  await desktop.locator('.mode-day').waitFor();
  assert.equal(await desktop.locator('[data-cal^="event:"]').count(), 5);

  // Writing: saved after a pause without moving the cursor, one step to undo, and still there after closing at once.
  const writer = await open({ viewport: { width: 1000, height: 800 } });
  await writer.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const block = (id, type, content, more) => ({ id, type, content, x: 0, y: 0, width: 700, height: 80, ...more });
    const projects = [{ id: 'p', title: 'Uni', emoji: '📘', context: [] }];
    const note = { id: 'n', title: 'Apuntes', emoji: '', projectId: 'p', updatedAt: 1, strokes: [], blocks: [block('t', 'text', '<h1>Apuntes</h1>', { isTitle: true }), block('b', 'text', 'hola'), block('c', 'code', 'x = 1', { language: 'python' }), block('g', 'table', JSON.stringify([['uno', 'dos']]))] };
    useWorkspace.setState({ projects, folders: [], notes: { n: note }, activeNoteId: 'n', activeProjectId: 'p', activeView: 'note', aiOpen: false, history: {} });
  });
  const content = (index) => writer.evaluate(async (index) => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().notes.n.blocks[index].content, index);
  for (const [index, id, field] of [[1, 'b', '.rich-block'], [2, 'c', 'pre'], [3, 'g', '.table-cell-editor']]) {
    await writer.locator(`[data-block-id="${id}"] ${field}`).first().click();
    await writer.keyboard.press('End');
    await writer.keyboard.type(' más');
    await writer.waitForTimeout(1900);
    assert.match(await content(index), / más/, id);
    await writer.keyboard.type(' y 2');
    await writer.waitForTimeout(1900);
    assert.match(await content(index), / más y 2/, id);
  }
  await writer.locator('[data-block-id="b"] .rich-block').click();
  assert.match(await writer.locator('[data-block-id="c"] pre').innerHTML(), /syn-number">2</);
  assert.equal(await writer.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().history.n.length), 3);
  await writer.keyboard.press('End');
  await writer.keyboard.type(' final');
  await writer.waitForTimeout(100);
  await writer.reload();
  await writer.locator('.app-frame').waitFor();
  assert.equal(await content(1), 'hola más y 2 final');
  console.log('Coinciding events, nights, busy days and unfinished text passed.');
} finally { await browser?.close(); server.kill(); }
