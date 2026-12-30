import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5193', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
  await page.addInitScript(() => localStorage.setItem('notehub-ai-provider', 'claude'));
  await page.route('**/api/ai/status*', (route) => route.fulfill({ json: { providers: { claude: true }, models: { claude: 'Claude' } } }));
  await page.route('**/api/ai/claude/models', (route) => route.fulfill({ json: { models: [] } }));
  const requests = [];
  await page.route('**/api/ai/complete', async (route) => {
    const request = route.request().postDataJSON(); requests.push(request);
    const search = request.context.find((item) => item.type === 'note-search');
    if (requests.length === 1) return route.fulfill({ json: { text: '', searchNotes: ['zeppelin', 'palabrainexistente'] } });
    if (requests.length === 2) return route.fulfill({ json: { text: '', readBlocks: [search.content.match(/block (\S+)/)[1]] } });
    return route.fulfill({ json: { text: 'Está en tu nota.' } });
  });
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5193'); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-frame').waitFor();
  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const { makeBlock } = await import('/src/lib/blockFactory.ts');
    const state = useWorkspace.getState();
    const projectId = state.projects.find((project) => project.id !== 'gym').id;
    state.addNote({ id: 'long-note', title: 'Apuntes largos', emoji: '◇', projectId, updatedAt: Date.now(), strokes: [], blocks: Array.from({ length: 30 }, (_, index) => ({ ...makeBlock('text', 0, 0), id: `block-${index}`, content: index === 25 ? '<p>El <b>Zéppelin</b> cruzó el lago en silencio aquella tarde de otoño</p>' : `<p>Párrafo ${index}</p>` })) });
    state.setActiveView('calendar'); state.setAiOpen(false);
  });
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Buscar en las notas' }).fill('zeppelin lago');
  const result = page.locator('.search-results button');
  await result.getByText(/cruzó el lago/).waitFor();
  assert.equal(await result.count(), 1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await result.click();
  const block = page.locator('.document-page [data-block-id="block-25"]');
  await block.waitFor(); await page.waitForTimeout(400);
  const box = await block.boundingBox();
  assert.ok(box.y > 0 && box.y < 852, `the matching block is on screen (${box.y})`);
  await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); useWorkspace.setState({ activeView: 'calendar', aiOpen: true }); });
  await page.locator('.ai-panel textarea').fill('¿Dónde apunté lo del dirigible?');
  await page.getByRole('button', { name: 'Enviar', exact: true }).click();
  await page.getByText('Está en tu nota.', { exact: true }).waitFor();
  const last = requests[2].context;
  // The AI gets the excerpt, then only the block it chose; never the outline or the other blocks.
  assert.match(last.find((item) => item.type === 'note-search').content, /1 file[\s\S]*no matches/);
  assert.deepEqual(last.filter((item) => item.type.startsWith('note-') && item.type !== 'note-search').map((item) => item.id), ['long-note:block-25']);
  assert.equal(last.some((item) => item.type === 'file-outline'), false);
  console.log('Note search passed.');
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* Already stopped. */ } }
