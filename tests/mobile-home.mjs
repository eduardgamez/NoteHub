import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5185', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5185'); break; }
    catch (error) { if (attempt >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-frame').waitFor();
  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const state = useWorkspace.getState();
    const id = state.createChatSession('global');
    state.appendChatMessage(id, { id: 'mobile-user', role: 'user', content: 'Una pregunta larga '.repeat(12), createdAt: Date.now() });
    state.appendChatMessage(id, { id: 'mobile-assistant', role: 'assistant', content: 'Respuesta con texto largo: ' + 'palabra'.repeat(60) + '\n\n```python\n' + 'x'.repeat(120) + '\n```', createdAt: Date.now() });
  });
  for (const width of [320, 375, 430, 768]) {
    await page.setViewportSize({ width, height: 812 });
    await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'calendar', aiOpen: false }));
    await page.locator('.ai-panel').waitFor({ state: 'detached' });
    for (const mode of ['Semana', 'Día', 'Mes']) {
      await page.getByRole('button', { name: mode, exact: true }).click();
      const box = await page.locator(mode === 'Mes' ? '.month-calendar' : mode === 'Día' ? '.agenda' : '.week-calendar').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, `${mode} overflows at ${width}`);
    }
    // The week is a table with about three days on screen, starting today; the rest is a swipe away.
    await page.getByRole('button', { name: 'Semana', exact: true }).click();
    const week = await page.locator('.week-calendar').evaluate((element) => ({ scrolls: element.scrollWidth > element.clientWidth * 2, day: element.querySelector('.day-column').offsetWidth, today: document.querySelector('.day-heading.today').getBoundingClientRect().left - element.querySelector('.time-column').getBoundingClientRect().right }));
    assert.ok(week.scrolls && Math.abs(week.day * 3 + 46 - width) < 4 && Math.abs(week.today) < 3, JSON.stringify(week));
    for (const tab of ['Proyectos', 'Gimnasio', 'Calendario']) {
      await page.locator('.app-tabs').getByRole('button', { name: tab, exact: true }).click();
      assert.equal(await page.locator('.page').evaluate((element) => element.scrollWidth > element.clientWidth + 1), false, `${tab} overflows at ${width}`);
    }
    await page.getByRole('button', { name: 'Abrir la IA', exact: true }).click();
    await page.waitForTimeout(320);
    const chat = await page.evaluate(() => {
      const rect = (element) => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom }; };
      const thread = document.querySelector('.ai-thread');
      return { boxes: ['.ai-panel', '.ai-composer', '.send-button'].map((selector) => rect(document.querySelector(selector))).concat([...document.querySelectorAll('.message')].map(rect)), overflow: thread.scrollWidth > thread.clientWidth + 1 };
    });
    for (const box of chat.boxes) assert.ok(box.left >= -1 && box.right <= width + 1, `chat overflow at ${width}: ${JSON.stringify(box)}`);
    assert.ok(chat.boxes[1].bottom <= 812);
    assert.equal(chat.overflow, false);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('.app-rail').waitFor();
  await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'calendar', aiOpen: true }));
  await page.waitForTimeout(300);
  const desktop = await page.evaluate(() => ['.app-rail', '.calendar-view', '.ai-panel'].map((selector) => document.querySelector(selector).getBoundingClientRect().left));
  assert.ok(desktop[0] < desktop[1] && desktop[1] < desktop[2]);
  console.log('Phone tabs, calendar modes, chat sheet and desktop columns passed.');
} finally {
  await browser?.close(); server.kill('SIGTERM');
}
