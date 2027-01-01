// Dragging sideways on a phone moves between Calendar, Projects and Gym, without taking the drags those pages already have.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5219', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, locale: 'es-ES' });
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) { try { await page.goto('http://127.0.0.1:5219'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  await page.locator('.app-frame').waitFor(); await page.waitForTimeout(300);
  const touch = await page.context().newCDPSession(page);
  const drag = async (dx, { y = 500, dy = 0, shot, hold = 0 } = {}) => {
    const send = (type, x, at) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: at }] });
    const from = dx < 0 ? 330 : 80;
    await send('touchStart', from, y); await page.waitForTimeout(hold);
    for (let step = 1; step <= 8; step++) { await send('touchMove', from + dx * step / 8, y + dy * step / 8); await page.waitForTimeout(25); }
    if (shot) await page.screenshot({ path: join(shots, shot) });
    await send('touchEnd'); await page.waitForTimeout(400);
    assert.equal(await page.locator('.project-workspace').count(), 1);
    assert.equal(await page.locator('.project-workspace').evaluate((element) => element.getBoundingClientRect().x), 0);
  };
  const view = () => page.locator('.project-workspace').getAttribute('data-view');
  const open = (name) => page.locator('.app-tabs button', { hasText: name }).tap();

  await page.getByRole('button', { name: 'Siguiente' }).tap();
  const day = await page.locator('.tab-title p').innerText();
  await drag(-60); assert.equal(await view(), 'calendar');
  assert.equal(await page.locator('.tab-title p').innerText(), day, 'a short drag keeps the open day');
  await drag(-40, { dy: -200 }); assert.equal(await view(), 'calendar', 'scrolling stays');
  await drag(200); assert.equal(await view(), 'calendar', 'nothing before the calendar');
  await drag(-230, { shot: 'tab-swipe.png' }); assert.equal(await view(), 'projects');
  await drag(-230); assert.equal(await view(), 'gym');
  assert.match(await page.locator('.app-tabs [aria-current]').innerText(), /Gimnasio/);
  await drag(-230); assert.equal(await view(), 'gym', 'nothing after the gym');
  // The bar of the gym's sections keeps its own drag.
  const bar = await page.locator('.gym-nav').boundingBox();
  await drag(230, { y: bar.y + bar.height / 2 }); assert.equal(await view(), 'gym');
  await drag(230); assert.equal(await view(), 'projects');
  await page.screenshot({ path: join(shots, 'projects-titles.png') });
  await drag(230); assert.equal(await view(), 'calendar');

  // The days of the week scroll first; past the last one, the next tab. Its header always changes tab.
  await page.getByRole('button', { name: 'Semana', exact: true }).tap(); await page.waitForTimeout(300);
  const week = page.locator('.week-calendar');
  await week.evaluate((element) => { element.scrollLeft = 0; }); await page.waitForTimeout(200);
  await drag(-230); assert.equal(await view(), 'calendar'); assert.ok(await week.evaluate((element) => element.scrollLeft) > 50);
  const hours = await page.locator('.time-column [data-hour]').evaluateAll((all) => all.map((hour) => Number(hour.dataset.hour)));
  assert.ok(hours[0] <= 6); assert.equal(hours.at(-1), 23);
  await week.evaluate((element) => { element.scrollTop = element.scrollHeight; }); await page.waitForTimeout(200);
  await page.screenshot({ path: join(shots, 'week-midnight.png') });
  await week.evaluate((element) => { element.scrollLeft = element.scrollWidth; }); await page.waitForTimeout(400);
  await drag(-230); assert.equal(await view(), 'projects');
  // A project is left to the right, as with its arrow, and only to the right; its folders stay as they were after a short drag.
  await page.locator('.project-item').first().tap(); await page.waitForTimeout(400); await page.locator('[data-picture]').waitFor({ state: 'detached' }); assert.equal(await view(), 'project');
  await page.evaluate(() => { document.querySelector('.project-page').dataset.same = 'yes'; });
  await drag(-230); assert.equal(await view(), 'project');
  await drag(60); assert.equal(await view(), 'project');
  assert.equal(await page.locator('.project-page').getAttribute('data-same'), 'yes');
  await drag(230, { shot: 'project-back.png' }); assert.equal(await view(), 'projects');
  // Settings and memory go back to the right, and only to the right.
  await page.getByRole('button', { name: 'Ajustes' }).tap(); await page.waitForTimeout(350);
  await drag(-230); assert.equal(await view(), 'settings');
  await page.getByRole('button', { name: /^Memoria/ }).tap(); await page.waitForTimeout(350);
  await drag(230); assert.equal(await view(), 'settings');
  await drag(60); assert.equal(await view(), 'settings');
  await drag(230, { y: 560, shot: 'settings-back.png' }); assert.equal(await view(), 'projects');
  await open('Calendario'); await page.waitForTimeout(300);
  // An event held and dragged is moved, not the tab.
  await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); const start = new Date(); start.setHours(3, 0, 0, 0); useWorkspace.setState({ calendarEvents: [{ id: 'early', title: 'Vuelo', start: start.toISOString(), end: new Date(start.getTime() + 7200000).toISOString(), color: 'green' }] }); });
  await page.locator('.agenda-hours').evaluate((element) => { element.scrollTop = 0; });
  const event = await page.locator('[data-cal="event:early"]').boundingBox();
  await drag(-200, { y: event.y + 20, hold: 700 }); assert.equal(await view(), 'calendar');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Semana', exact: true }).tap(); await page.waitForTimeout(300);
  assert.ok(Number(await page.locator('.time-column [data-hour]').first().getAttribute('data-hour')) <= 3, 'an event before six is reachable');
  // Going down leaves the logo, the title and the picker of sections where they were.
  await page.setViewportSize({ width: 393, height: 480 });
  const stays = async (name, picker, shot) => {
    await page.waitForTimeout(300);
    const places = () => page.locator(['.brand-button', '.tab-title', picker].filter(Boolean).join()).evaluateAll((all) => all.map((element) => Math.round(element.getBoundingClientRect().top)));
    const before = await places();
    const [logo] = before; assert.ok(logo >= 10 && logo <= 16, `${name}: logo at ${logo}`);
    const moved = await page.locator('.page').evaluate((element) => { element.scrollTop = 170; return element.scrollTop; });
    assert.ok(moved > 20, `${name} scrolls`); assert.deepEqual(await places(), before, name);
    await page.screenshot({ path: join(shots, shot) });
  };
  await page.getByRole('button', { name: 'Mes', exact: true }).tap(); await stays('month', '.calendar-controls .segmented', 'stick-month.png');
  await open('Proyectos'); await page.waitForTimeout(100);
  await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); useWorkspace.setState((state) => ({ projects: [...state.projects, ...Array.from({ length: 8 }, (_, index) => ({ id: `p${index}`, title: `Proyecto ${index}`, emoji: '📁', context: [] }))] })); });
  await stays('projects', '', 'stick-projects.png');
  await open('Gimnasio'); await page.locator('.gym-nav button', { hasText: 'Ejercicios' }).tap(); await stays('gym', '.gym-nav', 'stick-gym.png');
  assert.deepEqual(errors, []);
  console.log('Swiping between tabs passed.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
