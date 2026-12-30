import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5191', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => localStorage.setItem('notehub-ai-provider', 'claude'));
  await page.route('**/api/ai/status*', (route) => route.fulfill({ json: { providers: { claude: true }, models: { claude: 'Claude' } } }));
  await page.route('**/api/ai/claude/models', (route) => route.fulfill({ json: { models: [{ id: 'sonnet', label: 'Claude Sonnet', default: true, defaultReasoningEffort: 'medium', supportedReasoningEfforts: [] }] } }));
  const requests = [];
  let search = false;
  await page.route('**/api/ai/complete', async (route) => {
    const request = route.request().postDataJSON(); requests.push(request);
    const items = request.context.filter((item) => item.type === 'calendar-event' || item.type === 'task');
    await route.fulfill({ json: search ? requests.length === 1 ? { text: '', searchWeb: true } : { text: 'Resultado de la web.' }
      : requests.length === 1 ? { text: '', readWorkspace: ['calendar', 'tasks'] }
        : { text: `Propongo ${items.length} eliminaciones.`, proposals: [...new Map(items.map((item) => [item.id, item])).values()].map((item) => ({ kind: item.type === 'task' ? 'task.delete' : 'calendar.delete', title: 'Eliminar', description: item.content, after: 'Eliminar', payload: item.type === 'task' ? { taskId: item.id } : { eventId: item.id } })) } });
  });
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5191'); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.project-tile').first().waitFor();
  const send = async (text) => { await page.locator('.home-ai textarea').fill(text); await page.getByRole('button', { name: 'Send', exact: true }).click(); };
  await send('Elimina todos los recordatorios y eventos');
  await page.getByText(/^Propongo \d+ eliminaciones\.$/).waitFor();
  // Reading the workspace must not offer web search, which Claude would call as a placeholder.
  assert.deepEqual(requests.map((request) => request.permissions.web), [false, false]);
  assert.equal(await page.locator('.ai-error').count(), 0);
  search = true; requests.length = 0;
  await send('Busca una noticia de hoy');
  await page.getByText('Resultado de la web.', { exact: true }).waitFor();
  assert.deepEqual(requests.map((request) => request.permissions.web), [false, true]);
  console.log('Claude chat checks passed.');
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* Already stopped. */ } }
