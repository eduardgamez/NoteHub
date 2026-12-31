import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore', detached: true });
const shots = process.env.SHOTS;
let browser;
const store = (page, run, arg) => page.evaluate(`(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); return (${run})(useWorkspace, ${JSON.stringify(arg ?? null)}); })()`);
async function check(viewport, name) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: shots ? 2 : 1, hasTouch: name === 'iphone' });
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5197'); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-frame').waitFor();
  await store(page, `(store) => {
    const state = store.getState(), day = new Date(); day.setHours(17, 0, 0, 0); const end = new Date(day); end.setHours(18);
    state.addProject({ id: 'pa', title: 'Universidad', emoji: '🎓', context: [] });
    state.addProject({ id: 'pb', title: 'Trabajo', emoji: '💼', context: [] });
    state.addFolder({ id: 'fa', projectId: 'pa', title: 'Apuntes', context: [] });
    state.addFolder({ id: 'fb', projectId: 'pb', title: 'Informes', context: [] });
    state.addFolder({ id: 'fc', projectId: 'pb', parentId: 'fb', title: 'Borradores', context: [] });
    state.addNote({ id: 'doc', title: 'Resumen remo', emoji: '◇', projectId: 'pa', updatedAt: Date.now(), blocks: [], strokes: [] });
    state.addEvent({ id: 'ev', title: 'Clase de remo', start: day.toISOString(), end: end.toISOString(), color: 'green' });
    state.addTask({ id: 'ta', title: 'Pagar el club de remo', done: false, reminder: true, due: day.toISOString().slice(0, 10), checklist: [] });
    const chat = state.createChatSession('global');
    state.appendChatMessage(chat, { id: 'm', role: 'user', content: 'Plan de remo para marzo', createdAt: Date.now() });
    const other = state.createChatSession('project:pb');
    state.appendChatMessage(other, { id: 'm2', role: 'user', content: 'Presupuesto trimestral', createdAt: Date.now() });
    store.setState({ activeChatIds: {}, aiOpen: false });
    state.openProject('pa');
  }`);
  const where = () => store(page, `(store) => { const s = store.getState(), n = s.notes.doc; return [n.projectId, n.folderId ?? '', s.activeProjectId, s.activeView]; }`);
  const move = async (place, shot) => {
    await page.getByRole('button', { name: 'Opciones de Resumen remo' }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Mover a…' }).click();
    if (shot) { await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/${name}-mover.png` }); }
    const list = await page.locator('.places').boundingBox();
    assert.ok(list.x >= 0 && list.x + list.width <= viewport.width && list.y + list.height <= viewport.height, 'the list fits on the screen');
    await page.getByRole('menuitem', { name: place }).click();
    await page.locator('.project-context-menu').waitFor({ state: 'detached' });
  };
  await move('Apuntes', shots);
  const view = name === 'iphone' ? 'project' : 'note';
  assert.deepEqual(await where(), ['pa', 'fa', 'pa', view]);
  await move('Borradores');
  // Open, it stays open with its new project; from the phone's list, the list stays.
  assert.deepEqual(await where(), ['pb', 'fc', view === 'note' ? 'pb' : 'pa', view]);
  if (view === 'project') await store(page, `(store) => store.getState().openProject('pb')`);
  await page.locator('.tree-documents .tree-documents [data-note="doc"]').waitFor();

  const search = async (query) => {
    await store(page, `(store) => { store.getState().setActiveView('calendar'); store.getState().setAiOpen(false); }`);
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Buscar en todo' }).fill(query);
    await page.locator('.search-results button').first().waitFor();
  };
  const result = (kind) => page.locator(`.search-results [data-kind="${kind}"]`).first();
  await search('remo');
  const kinds = await page.locator('.search-results button').evaluateAll((items) => [...new Set(items.map((item) => item.dataset.kind))]);
  assert.deepEqual(kinds.sort(), ['chat', 'event', 'exercise', 'note', 'task']);
  if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/${name}-buscar.png` }); }
  await result('event').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.reminder-popover textarea, .reminder-popover input')].some((field) => field.value === 'Clase de remo'));
  await page.keyboard.press('Escape');
  await search('club remo'); await result('task').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.reminder-popover textarea, .reminder-popover input')].some((field) => field.value === 'Pagar el club de remo'));
  await page.keyboard.press('Escape');
  await search('remo en t'); await result('exercise').click();
  await page.locator('.gym-peek').getByText('Remo en T').first().waitFor();
  await page.getByRole('button', { name: 'Volver a ejercicios' }).click();
  await page.locator('.gym-peek').waitFor({ state: 'detached' });
  await search('plan marzo'); await result('chat').click();
  await page.locator('.ai-panel').getByText('Plan de remo para marzo').first().waitFor();
  await search('presupuesto'); await result('chat').click();
  await page.locator('.ai-panel').getByText('Presupuesto trimestral').first().waitFor();
  assert.equal(await store(page, `(store) => store.getState().activeProjectId`), 'pb');
  assert.deepEqual(errors, []);
  await page.close();
}
try {
  browser = await chromium.launch();
  await check({ width: 1280, height: 800 }, 'ordenador');
  await check({ width: 393, height: 852 }, 'iphone');
  console.log('Moving documents and searching everything passed.');
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* Already stopped. */ } }
