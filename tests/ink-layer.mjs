import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// Drawings stay put when blocks are deleted or added, and the lasso moves, resizes, recolors and deletes them.
const PORT = 5211;
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const viewport = { width: 402, height: 874 };
  const context = await browser.newContext({ viewport, screen: viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'es-ES' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let i = 0; ; i++) { try { await page.goto(`http://127.0.0.1:${PORT}`); break; } catch (error) { if (i >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  await page.locator('.app-frame').waitFor();
  const cdp = await context.newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const drag = async (...points) => { await touch('touchStart', points[0]); for (const point of points.slice(1)) { await touch('touchMove', point); await page.waitForTimeout(15); } await touch('touchEnd'); await page.waitForTimeout(120); };
  const strokes = () => page.evaluate(async () => { const state = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); return state.notes[state.activeNoteId].strokes; });
  const ink = () => page.evaluate(() => { const { x, y, right, bottom } = document.querySelector('.ink-layer path').getBoundingClientRect(); return { x, y, right, bottom }; });
  const near = (a, b, message) => { for (const key of Object.keys(a)) assert.ok(Math.abs(a[key] - b[key]) < 2, `${message}: ${JSON.stringify([a, b])}`); };

  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const { makeBlock } = await import('/src/lib/blockFactory.ts');
    const { notes } = useWorkspace.getState(), note = notes.sensitivity;
    const blocks = [note.blocks[0], ...['a', 'b', 'c'].map((id) => ({ ...makeBlock('text', 0, 0), id, content: 'hola mundo '.repeat(20) }))];
    // One drawing from before: it hangs from the last block.
    const old = { id: 'old', color: '#252523', width: 4, space: 'block', anchorBlockId: 'c', anchorOrigin: { x: 58, y: 700 }, points: [{ x: 100, y: 60 }, { x: 180, y: 120 }, { x: 260, y: 60 }], bounds: { x: 92, y: 52, width: 176, height: 76 } };
    useWorkspace.setState({ activeView: 'note', activeProjectId: note.projectId, activeNoteId: note.id, aiOpen: false, sidebarOpen: false, tool: 'select', selectedIds: [], history: {}, future: {}, notes: { ...notes, sensitivity: { ...note, blocks, strokes: [old] } } });
  });
  for (let i = 0; i < 40 && (await strokes())[0].space !== 'document'; i++) await page.waitForTimeout(100);
  assert.equal((await strokes())[0].space, 'document');
  const before = await ink();
  const remove = (ids) => page.evaluate(async (ids) => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); useWorkspace.setState({ selectedIds: ids }); useWorkspace.getState().removeSelectedBlocks(); await new Promise((resolve) => setTimeout(resolve, 200)); }, ids);
  await remove(['a', 'b', 'c']);
  near(await ink(), before, 'the drawing stays when its blocks go');
  const frame = await page.locator('.document-page-frame').boundingBox();
  assert.ok(frame.y + frame.height > before.bottom, 'and the page is not cut above it');
  await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); const { makeBlock } = await import('/src/lib/blockFactory.ts'); useWorkspace.getState().insertBlockAfter('sensitivity', { ...makeBlock('text', 0, 0), id: 'n', content: 'nuevo '.repeat(40) }); await new Promise((resolve) => setTimeout(resolve, 200)); });
  near(await ink(), before, 'and when blocks are added');

  // The toolbar slides, and the lasso selects.
  assert.ok(await page.locator('.canvas-toolbar').evaluate((bar) => bar.scrollWidth > bar.clientWidth), 'the toolbar slides');
  await page.getByTitle('Seleccionar dibujos').tap();
  const { x, y, right, bottom } = before;
  const loop = () => drag([x - 15, y - 15], [right + 15, y - 15], [right + 15, bottom + 15], [x - 15, bottom + 15], [x - 15, y - 10]);
  await loop();
  await page.getByRole('button', { name: 'Eliminar el dibujo' }).waitFor();
  await page.screenshot({ path: '/tmp/ink-selected.png' });
  await drag([(x + right) / 2, y + 5], [(x + right) / 2 + 20, y + 30], [(x + right) / 2 + 40, y + 65]);
  near(await ink(), { x: x + 40, y: y + 60, right: right + 40, bottom: bottom + 60 }, 'dragging moves it');
  const handle = await page.locator('.ink-resize-handle').boundingBox(), hx = handle.x + handle.width / 2, hy = handle.y + handle.height / 2;
  const moved = await ink();
  await drag([hx, hy], [hx + 20, hy + 7], [hx + 40, hy + 14]);
  const bigger = await ink();
  assert.ok(bigger.right - bigger.x > (moved.right - moved.x) * 1.3 && Math.abs(bigger.x - moved.x) < 3, `the corner resizes it: ${JSON.stringify([moved, bigger])}`);
  await page.getByRole('button', { name: 'Color del trazo' }).tap();
  await page.getByRole('button', { name: 'Rojo' }).tap();
  assert.equal((await strokes())[0].color, '#b64a48');
  await page.screenshot({ path: '/tmp/ink-color.png' });
  await page.getByRole('button', { name: 'Eliminar el dibujo' }).tap();
  assert.equal((await strokes()).length, 0);
  for (let i = 0; i < 4; i++) await page.getByTitle('Deshacer', { exact: true }).tap();
  near(await ink(), before, 'undo brings it back');
  // With fewer than three columns nothing scrolls sideways, not even with a drawing or a table past the edge.
  const sideways = (type) => page.evaluate(async (type) => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const { makeBlock } = await import('/src/lib/blockFactory.ts');
    const { notes } = useWorkspace.getState(), note = notes.sensitivity;
    const blocks = [note.blocks[0], ...['p', 'q'].map((id) => ({ ...makeBlock(type, 0, 0), id, content: type === 'table' ? JSON.stringify([Array(6).fill('x')]) : 'hola', layoutGroupId: 'p', layoutColumnId: id }))];
    const strokes = type === 'text' ? [{ id: 'far', color: '#000', width: 2, space: 'document', points: [{ x: 100, y: 300 }, { x: 1200, y: 300 }], bounds: { x: 92, y: 292, width: 1116, height: 16 } }] : [];
    useWorkspace.setState({ notes: { ...notes, sensitivity: { ...note, blocks, strokes } } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const view = document.querySelector('.document-viewport');
    const box = document.querySelector('.document-block-row').getBoundingClientRect();
    return [view.scrollWidth - view.clientWidth, view.scrollHeight - view.clientHeight, Math.round(box.left - (view.clientWidth - box.right))];
  }, type);
  for (const type of ['table', 'text']) assert.deepEqual(await sideways(type), [0, 0, 0], `two ${type} columns stay still, with equal margins`);
  // Tapping an empty part of the page writes nowhere, and stops the writing.
  await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().setTool('select'));
  const writing = () => page.evaluate(() => Boolean(document.activeElement?.isContentEditable || window.getSelection().anchorNode?.parentElement?.closest('[contenteditable=true]')));
  const text = page.locator('[data-block-id=p] [contenteditable=true]').first(), { y: top, height } = await text.boundingBox();
  for (const press of [(x, y) => page.touchscreen.tap(x, y), (x, y) => page.mouse.click(x, y)]) for (const gap of [12, 60, 300]) {
    await press(120, top + height + gap);
    assert.equal(await writing(), false, `nothing is written from a gap ${gap}px below`);
    await press(30, top + height / 2);
    assert.equal(await writing(), true, 'a text block is written in');
    await press(120, top + height + gap);
    assert.equal(await writing(), false, 'and a tap outside stops it');
  }
  console.log('Drawing layer checks passed.');
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* already closed */ } }
