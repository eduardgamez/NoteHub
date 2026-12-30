// The highlight of each set of options glides when tapped and follows the finger (SlidingSet.tsx).
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5197'); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-tabs').waitFor();
  await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ aiOpen: false }));
  const touch = await page.context().newCDPSession(page);
  const send = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
  const centre = async (locator) => { const box = await locator.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const option = (set, name) => page.locator(set).getByRole('button', { name, exact: true });
  const chosen = (set) => page.locator(`${set} button.active`).innerText();
  const gap = async (set, name) => Math.abs((await centre(page.locator(`${set} > .sliding-thumb`))).x - (await centre(option(set, name))).x);
  const drag = async (set, from, to, end = 'touchEnd') => {
    const a = await centre(option(set, from)), b = await centre(option(set, to));
    await send('touchStart', a.x, a.y);
    for (let step = 1; step <= 10; step++) { await send('touchMove', a.x + (b.x - a.x) * step / 10, a.y); await page.waitForTimeout(16); }
    await page.waitForTimeout(200);
    const held = { gap: await gap(set, to), chosen: await chosen(set), lit: await page.locator(`${set} button[data-on]`).innerText() };
    await send(end); await page.waitForTimeout(500);
    return held;
  };

  // A tap glides: some frames show the highlight between both options.
  assert.ok(await gap('.segmented', 'Día') < 1);
  // On a slow phone too: opening the week or the month must not eat the movement.
  await touch.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (const [set, index] of [['.segmented', 1], ['.segmented', 0], ['.segmented', 2], ['.app-tabs', 2], ['.app-tabs', 0], ['.segmented', 2]]) {
    const between = await page.evaluate(async ([set, index]) => {
      const thumb = document.querySelector(`${set} > .sliding-thumb`), left = () => thumb.getBoundingClientRect().left, start = left(), seen = [], from = performance.now();
      document.querySelectorAll(`${set} button`)[index].click();
      while (performance.now() - from < 1100) { await new Promise(requestAnimationFrame); seen.push([performance.now(), left()]); }
      const last = seen.at(-1)[1], moving = seen.filter(([, x]) => Math.abs(x - start) > 2 && Math.abs(x - last) > 2);
      return { frames: moving.length, time: moving.length ? moving.at(-1)[0] - moving[0][0] : 0 };
    }, [set, index]);
    assert.ok(between.frames >= 4 && between.time > 120, `${set} ${index}: ${JSON.stringify(between)}`);
  }
  await touch.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  assert.equal(await chosen('.segmented'), 'Mes');

  // A drag moves the highlight with the finger and chooses on release.
  let held = await drag('.segmented', 'Mes', 'Día');
  assert.ok(held.gap < 2 && held.chosen === 'Mes' && held.lit === 'Día', JSON.stringify(held));
  assert.equal(await chosen('.segmented'), 'Día'); assert.ok(await gap('.segmented', 'Día') < 1);
  // Interrupted by the system: nothing changes and the highlight returns.
  await drag('.segmented', 'Día', 'Mes', 'touchCancel');
  assert.equal(await chosen('.segmented'), 'Día'); assert.ok(await gap('.segmented', 'Día') < 1);

  held = await drag('.app-tabs', 'Calendario', 'Gimnasio');
  assert.ok(held.gap < 2, JSON.stringify(held));
  assert.equal(await chosen('.app-tabs'), 'Gimnasio'); await page.locator('.gym-app').waitFor();
  const gym = await page.locator('.gym-nav button').allInnerTexts();
  await drag('.gym-nav', gym[0], gym.at(-1)); assert.equal(await chosen('.gym-nav'), gym.at(-1));
  await option('.app-tabs', 'Calendario').tap(); await page.waitForTimeout(500);
  assert.equal(await chosen('.app-tabs'), 'Calendario'); assert.ok(await gap('.app-tabs', 'Calendario') < 1);

  // The three tabs share one header: logo, title and + stay in place.
  const places = [];
  for (const tab of ['Calendario', 'Proyectos', 'Gimnasio']) {
    await option('.app-tabs', tab).tap(); await page.locator('.tab-title h1', { hasText: tab }).waitFor();
    // Something to scroll, so that iOS lets the page be pulled down, but no more than a pixel when the content fits.
    const spare = (selector) => page.locator(selector).evaluate((element) => element.scrollHeight - element.clientHeight);
    if (tab === 'Calendario') {
      // The day and the week scroll only their hours, under a header that stays still; the month scrolls whole.
      for (const [mode, scroller] of [['Semana', '.week-calendar'], ['Mes', '.page'], ['Día', '.agenda-hours']]) {
        await option('.segmented', mode).tap(); await page.locator(`.mode-${{ Semana: 'week', Mes: 'month', Día: 'day' }[mode]}`).waitFor();
        assert.ok(await spare(scroller) >= 1, `${mode}: ${await spare(scroller)}`);
        if (mode !== 'Mes') assert.equal(await spare('.page'), 0, `${mode}: the header scrolls too`);
      }
    } else assert.equal(await spare('.page'), 1, tab);
    places.push(await page.evaluate(() => ['.brand-button', '.tab-title h1', '.tab-title p', '.tab-header .primary'].map((selector) => { const box = document.querySelector(selector).getBoundingClientRect(); return [selector.endsWith('primary') ? box.right : box.left, box.top].map(Math.round); })));
  }
  assert.deepEqual(places[1], places[0]); assert.deepEqual(places[2], places[0]);
  // Settings keep the highlight on the tab they came from, and go back to it.
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  assert.equal(await chosen('.app-tabs'), 'Gimnasio');
  await page.getByRole('button', { name: 'Volver', exact: true }).click(); await page.locator('.gym-app').waitFor();
  // The logo returns to today.
  await page.getByRole('button', { name: 'Ir a hoy', exact: true }).click(); await page.waitForTimeout(500);
  assert.equal(await chosen('.app-tabs'), 'Calendario'); assert.equal(await chosen('.segmented'), 'Día');

  // The days of the week, too.
  const days = page.locator('.week-strip button');
  const from = await centre(days.first()), to = await centre(days.last());
  await days.first().tap(); await page.waitForTimeout(300);
  await send('touchStart', from.x, from.y);
  for (let step = 1; step <= 10; step++) await send('touchMove', from.x + (to.x - from.x) * step / 10, from.y);
  await send('touchEnd'); await page.waitForTimeout(500);
  assert.ok(await days.last().evaluate((day) => day.classList.contains('active')));

  // The language saves and reloads; the appearance changes at once.
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const look = '.theme-setting:not([role])';
  await drag(look, 'Sistema', 'Oscuro');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.screenshot({ path: '/tmp/s-dark.png' });
  await drag('.theme-setting[role]', 'Español', 'English');
  await page.locator('.app-tabs').getByRole('button', { name: 'Calendar', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Settings' }).waitFor(); assert.equal(await page.locator('.theme-setting[role] button.active').innerText(), 'English');
  assert.deepEqual(errors, []);
  console.log('Sliding sets passed.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
