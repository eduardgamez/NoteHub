import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// Settings can hide the gym section without deleting anything.
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5198', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
  const requests = [];
  await page.addInitScript(() => localStorage.setItem('notehub-ai-provider', 'claude'));
  await page.route('**/api/**', (route) => { if (route.request().url().endsWith('/complete')) { requests.push(route.request().postDataJSON()); return route.fulfill({ json: { text: 'Respuesta de prueba.' } }); } return route.fulfill({ json: { providers: { claude: true }, models: route.request().url().endsWith('/models') ? [] : { claude: 'Claude' } } }); });
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5198'); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  const button = (name) => page.getByRole('button', { name, exact: true });
  const frame = page.locator('.app-frame');
  await frame.waitFor();
  await page.evaluate(async () => { (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().setAiOpen(false); });
  await button('Gimnasio').click(); await button('Entrenamiento vacío').click(); await button('Minimizar entrenamiento').click();
  await page.locator('.app-dock-workout').waitFor();
  await page.locator('.app-tabs').getByText('Calendario').click(); await button('Ajustes').click();
  await button('Mostrar el gimnasio').click();
  await page.locator('.app-dock-workout').waitFor({ state: 'detached' });
  assert.deepEqual(await page.locator('.app-tabs button').allTextContents(), ['Calendario', 'Proyectos']);
  if (process.env.SHOT) { await button('Mostrar el gimnasio').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: process.env.SHOT }); }
  const trace = async (where) => assert.ok(!/gimnasio|entren/i.test(await frame.innerText()), `gym shown in ${where}`);
  for (const name of ['Calendario', 'Proyectos']) { await page.locator('.app-tabs').getByText(name).click(); await trace(name); }
  await page.evaluate(async () => { (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().setActiveView('profile'); });
  await page.getByRole('heading', { name: 'Memoria' }).waitFor(); await trace('Memoria');
  await button('Abrir la IA').click(); await page.getByText('¿Qué me queda hoy?').waitFor(); await trace('IA');
  await page.getByRole('textbox', { name: 'Pregunta o pide algo' }).fill('¿Qué puedes hacer?'); await button('Enviar').click();
  await page.getByText('Respuesta de prueba.').waitFor();
  const { context } = requests[0];
  assert.ok(context.some((item) => item.id === 'gym-off'));
  assert.ok(!context.some((item) => item.type === 'workspace-file-map' && /project gym /.test(item.content)));
  await button('Cerrar la IA').click();
  // It survives a reload and, turned on again, the workout is still there.
  await page.waitForTimeout(600); await page.reload(); await page.locator('.app-tabs').waitFor(); await trace('reload');
  await page.evaluate(async () => { const state = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); state.setAiOpen(false); state.setActiveView('settings'); });
  await button('Mostrar el gimnasio').click();
  await page.locator('.app-dock-workout').waitFor(); await page.locator('.app-tabs').getByText('Gimnasio').waitFor();
  console.log('Gym section: hidden everywhere, kept, and back with its workout.');
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* already closed */ } }
