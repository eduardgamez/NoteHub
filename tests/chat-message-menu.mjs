import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
 browser = await chromium.launch();
 const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
 await page.route('**/api/ai/status*', (route) => route.fulfill({ json: { providers: { openai: true }, models: { openai: 'gpt-5-mini' } } }));
 const requests = [];
 await page.route('**/api/ai/complete', async (route) => { requests.push(route.request().postDataJSON()); await route.fulfill({ json: { text: 'Respuesta nueva.', proposals: [] } }); });
 for (let attempt = 0; ; attempt++) {
  try { await page.goto('http://127.0.0.1:5197'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
 }
 await page.locator('.app-frame').waitFor();
 await page.evaluate(async () => {
  const { useWorkspace } = await import('/src/store/useWorkspace.ts');
  const store = useWorkspace.getState(); const id = store.createChatSession('global');
  store.finishMemoryReview(store.personalProfile);
  const add = (key, role, content) => store.appendChatMessage(id, { id: key, role, content, createdAt: Date.now() });
  add('q1', 'user', 'Hola, ¿qué tengo hoy?'); add('a1', 'assistant', 'Hoy tienes **dentista** a las 10:00.');
  add('q2', 'user', 'Muévelo a las once'); add('a2', 'assistant', 'Hecho, a las 11:00.');
  store.setAiOpen(true);
 });
 const body = (text) => page.locator('.message-body').filter({ hasText: text });
 await body('Hecho').waitFor();
 await page.waitForTimeout(500);
 const client = await page.context().newCDPSession(page);
 const hold = async (text) => {
  const box = await body(text).boundingBox();
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 30, y: box.y + box.height / 2 }] });
  await page.waitForTimeout(600);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.getByRole('menu').waitFor();
 };
 const item = (name) => page.getByRole('menuitem', { name, exact: true });
 const thread = () => page.locator('.message-body').allInnerTexts();

 await hold('Hecho');
 assert.equal(await item('Editar mensaje').count(), 0);
 await item('Borrar mensaje').tap();
 assert.equal((await thread()).length, 3);

 await hold('dentista'); await item('Seleccionar texto').tap();
 assert.match(await page.evaluate(() => getSelection().toString()), /dentista a las 10:00/);
 await page.locator('.ai-composer textarea').tap();

 const input = page.locator('.ai-composer textarea');
 await input.fill('Borrador');
 await hold('Muévelo');
 if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu.png` });
 await item('Editar mensaje').tap();
 assert.equal(await input.inputValue(), 'Muévelo a las once');
 await page.getByRole('button', { name: 'Cancelar edición' }).tap();
 assert.equal(await input.inputValue(), 'Borrador');

 await hold('qué tengo hoy'); await item('Editar mensaje').tap();
 await input.fill('¿Qué tengo mañana?');
 if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/editar.png` });
 await page.getByRole('button', { name: 'Enviar', exact: true }).tap();
 await body('Respuesta nueva.').waitFor();
 assert.deepEqual((await thread()).map((text) => text.trim()), ['¿Qué tengo mañana?', 'Respuesta nueva.']);
 assert.deepEqual(requests[0].messages.map((message) => message.content), ['¿Qué tengo mañana?']);
 console.log('chat message menu ok');
} finally { await browser?.close(); process.kill(-server.pid); }
