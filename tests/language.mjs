import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// Settings switches the whole interface to English and back, keeping the user's data.
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: { gemini: true }, models: [] } }));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5197'); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.locator('.app-frame').waitFor();
  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const state = useWorkspace.getState(); state.setAiOpen(false);
    state.addProject({ ...state.projects[0], id: 'mine', title: 'Física de Edu' });
  });
  await button('Ajustes').click();
  assert.equal(await button('Español').getAttribute('aria-pressed'), 'true');
  await button('English').click();
  await button('Projects').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await page.evaluate(async () => { (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().setAiOpen(false); });
  await button('Calendar').click(); await page.evaluate(async () => { (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().setAiOpen(false); });
  await button('Create').click();
  assert.deepEqual(await page.locator('.reminder-moment > span').allTextContents(), ['Start', 'End']);
  await button('Reminder').click();
  assert.deepEqual(await page.locator('.reminder-moment > span').allTextContents(), ['When']);
  await page.getByLabel('Close creation').click();
  await button('Projects').click();
  await page.getByText('Física de Edu').first().waitFor();
  await button('Gym').click(); await button('Exercises').click();
  await page.getByText('Bench press', { exact: true }).waitFor();
  await button('Calendar').click(); await button('Settings').click(); await button('Español').click();
  await button('Proyectos').waitFor();
  // The app reloads on the same page, and only that time.
  await page.getByRole('heading', { name: 'Ajustes' }).waitFor();
  await page.reload(); await button('Proyectos').waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Ajustes' }).count(), 0);
  console.log('Language: English and back, with the user data kept.');
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* already closed */ } }
