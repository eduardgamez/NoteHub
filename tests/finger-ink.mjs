import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// On a phone one finger draws or erases and two scroll; on a tablet fingers only scroll. Blocks are edited with the arrow.
const PORT = 5207;
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const open = async (viewport) => {
    const context = await browser.newContext({ viewport, screen: viewport, hasTouch: true, isMobile: true, locale: 'es-ES' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
    for (let i = 0; ; i++) { try { await page.goto(`http://127.0.0.1:${PORT}`); break; } catch (error) { if (i >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
    await page.locator('.app-frame').waitFor();
    const cdp = await context.newCDPSession(page);
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const setup = (columns, tool, types = []) => page.evaluate(async ({ columns, tool, types }) => {
      const { useWorkspace } = await import('/src/store/useWorkspace.ts');
      const { makeBlock } = await import('/src/lib/blockFactory.ts');
      const state = useWorkspace.getState(), note = state.notes.sensitivity;
      const row = Array.from({ length: columns }, (_, i) => {
        const type = types[i] ?? 'text';
        const content = type === 'table' ? JSON.stringify([['uno', 'dos'], ['tres', 'cuatro']]) : type === 'text' ? 'hola mundo '.repeat(8) : type === 'code' ? 'print(1)' : undefined;
        return { ...makeBlock(type, 0, 0), id: `c${i}`, ...(content ? { content } : {}), layoutGroupId: 'c0', layoutColumnId: `k${i}` };
      });
      useWorkspace.setState({ activeView: 'note', activeProjectId: note.projectId, activeNoteId: note.id, aiOpen: false, sidebarOpen: false, tool, selectedIds: [], activeBlockId: null, history: {}, future: {}, notes: { ...state.notes, [note.id]: { ...note, strokes: [], blocks: [note.blocks.find((block) => block.isTitle), ...row, { ...makeBlock('drawing', 0, 0), id: 'space', height: 2600 }] } } });
      await new Promise((resolve) => setTimeout(resolve, 200));
      document.querySelector('.document-viewport').scrollTo(0, 0);
    }, { columns, tool, types });
    const read = () => page.evaluate(async () => {
      const { useWorkspace } = await import('/src/store/useWorkspace.ts');
      const view = document.querySelector('.document-viewport');
      const note = useWorkspace.getState().notes.sensitivity;
      return { strokes: note.strokes.length, ids: note.blocks.map((block) => block.id), left: view.scrollLeft, top: view.scrollTop };
    });
    const setTool = (tool) => page.evaluate(async (tool) => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().setTool(tool), tool);
    // Where the last stroke is painted, in screen pixels.
    const inkBox = () => page.evaluate(() => { const { x, y, right, bottom } = [...document.querySelectorAll('.ink-layer path')].at(-2).getBoundingClientRect(); return [x, y, right, bottom]; });
    const one = async (from, to) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) { await touch('touchMove', [from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8]); await page.waitForTimeout(12); } await touch('touchEnd'); await page.waitForTimeout(60); };
    const two = async (dx, dy, { late = 0, hold = false } = {}) => {
      const a = [180, 500], b = [260, 520];
      await touch('touchStart', a);
      if (late) { await touch('touchMove', [a[0] + 4, a[1] - 9]); await page.waitForTimeout(late); }
      await touch('touchStart', a, b);
      for (let i = 1; i <= 8; i++) { await touch('touchMove', [a[0] + dx * i / 8, a[1] + dy * i / 8], [b[0] + dx * i / 8, b[1] + dy * i / 8]); await page.waitForTimeout(12); }
      if (hold) await page.waitForTimeout(150);
      await touch('touchEnd', [b[0] + dx, b[1] + dy]); await touch('touchEnd');
      await page.waitForTimeout(60);
    };
    return { context, page, setup, setTool, read, inkBox, one, two };
  };

  const phone = await open({ width: 402, height: 874 });
  for (const columns of [1, 2, 3]) {
    await phone.setup(columns, 'ink');
    await phone.one([100, 400], [200, 460]);
    let state = await phone.read();
    assert.equal(state.strokes, 1, `one finger draws with ${columns} columns`);
    assert.equal(state.top, 0);
    // The scroll is held at the end so there is no glide and the distances are exact.
    await phone.two(columns === 3 ? -120 : 0, -200, { late: 80, hold: true });
    state = await phone.read();
    assert.equal(state.strokes, 1, 'scrolling leaves no stray stroke');
    assert.ok(Math.abs(state.top - 200) < 14, `two fingers scroll down (${state.top})`);
    if (columns === 3) assert.ok(Math.abs(state.left - 120) < 8, `and sideways (${state.left})`);
    await phone.one([100, 400], [200, 460]);
    const box = await phone.inkBox();
    [100, 400, 200, 460].forEach((expected, i) => assert.ok(Math.abs(box[i] - expected) < 7, `ink under the finger with ${columns} columns: ${box}`));
    assert.equal((await phone.read()).strokes, 2);
    await phone.setTool('eraser');
    await phone.two(0, 60, { late: 80, hold: true });
    assert.equal((await phone.read()).strokes, 2, 'scrolling does not erase');
    const [x, y, right, bottom] = await phone.inkBox();
    await phone.one([(x + right) / 2, y - 25], [(x + right) / 2, bottom + 25]);
    assert.equal((await phone.read()).strokes, 1, 'one finger erases');
  }
  await phone.setTool('ink');
  const before = (await phone.read()).top;
  await phone.two(0, -160);
  await phone.page.waitForTimeout(500);
  assert.ok((await phone.read()).top - before > 190, 'the page glides on after a flick');
  await phone.setup(3, 'select');
  await phone.one([200, 600], [200, 400]);
  assert.ok((await phone.read()).top > 100 && (await phone.read()).strokes === 0, 'with the arrow one finger scrolls');

  // The block menu gets its own taps, never the block behind it, whatever the row and the option.
  for (const columns of [1, 2, 3]) for (const above of ['drawing', 'text']) {
    await phone.setup(columns, 'select');
    await phone.page.evaluate(async (above) => {
      const { useWorkspace } = await import('/src/store/useWorkspace.ts');
      const { makeBlock } = await import('/src/lib/blockFactory.ts');
      const state = useWorkspace.getState(), note = state.notes.sensitivity;
      const behind = { ...makeBlock(above, 0, 0), id: 'behind', ...(above === 'text' ? { content: 'detrás '.repeat(60) } : {}) };
      useWorkspace.setState({ notes: { ...state.notes, sensitivity: { ...note, blocks: note.blocks.toSpliced(1, 0, behind) } } });
    }, above);
    for (let i = 0; i < columns; i++) {
      const block = phone.page.locator(`[data-block-id=c${i}]`);
      await block.evaluate((element) => element.scrollIntoView({ inline: 'center' }));
      await phone.page.evaluate(() => { document.querySelector('.document-viewport').scrollTop = 0; });
      await block.tap();
      const missed = await block.locator('.block-actions button').evaluateAll((buttons) => buttons.flatMap((button) => {
        const { left, right, top, bottom } = button.getBoundingClientRect();
        return [[left + 3, top - 6], [right - 3, top - 6], [left + 3, bottom - 2], [right - 3, bottom - 2], [(left + right) / 2, (top + bottom) / 2]].filter(([x, y]) => !button.contains(document.elementFromPoint(x, y))).map((point) => `${button.title} ${point} ${document.elementFromPoint(...point)?.className}`);
      }));
      assert.deepEqual(missed, [], `menu of column ${i + 1} of ${columns} over a ${above} block`);
    }
    await phone.setTool('ink');
    assert.equal(await phone.page.locator('.block-chrome:visible').count(), 0, 'no dead menu while drawing');
  }

  // Every kind of block can be deleted by touch in a wide row, and it comes back.
  for (const types of [['text', 'code', 'table'], ['drawing', 'checklist', 'image']]) for (let i = 0; i < 3; i++) {
    await phone.setup(3, 'select', types);
    const block = phone.page.locator(`[data-block-id=c${i}]`);
    await block.evaluate((element) => element.scrollIntoView({ inline: 'center', block: 'nearest' }));
    await phone.page.evaluate(() => { document.querySelector('.document-viewport').scrollTop = 0; });
    await phone.page.waitForTimeout(80);
    const { width } = await block.boundingBox();
    await block.tap({ position: types[i] === 'table' ? { x: 30, y: 14 } : { x: width / 2 / 0.5313, y: 14 } }).catch(() => block.tap());
    await block.getByTitle('Eliminar', { exact: true }).tap();
    assert.ok(!(await phone.read()).ids.includes(`c${i}`), `${types[i]} is deleted`);
    await phone.page.getByTitle('Deshacer', { exact: true }).tap();
    assert.ok((await phone.read()).ids.includes(`c${i}`), `${types[i]} comes back`);
  }

  // Selecting, resizing and moving in the same wide row.
  await phone.setup(3, 'select', ['drawing', 'code', 'text']);
  const first = phone.page.locator('[data-block-id=c0]');
  await first.tap();
  const handle = await first.locator('.resize-handle').boundingBox(), height = (await first.boundingBox()).height;
  await phone.one([handle.x + handle.width / 2, handle.y + handle.height / 2], [handle.x + handle.width / 2, handle.y + 80]);
  assert.ok((await first.boundingBox()).height > height + 50, 'a drawing space is resized');
  // Chrome swallows a tap that lands right after a drag.
  await phone.page.waitForTimeout(400);
  await first.getByTitle('Seleccionar varios').tap();
  await phone.page.locator('[data-block-id=c1]').tap();
  await phone.page.getByText('2 bloques').waitFor();
  await phone.page.getByRole('button', { name: 'Quitar la selección' }).tap();
  await first.tap({ position: { x: 60, y: 40 } });
  const grip = await first.getByRole('button', { name: 'Mover bloque' }).boundingBox();
  await phone.one([grip.x + 16, grip.y + 14], [150, 600]);
  const moved = (await phone.read()).ids;
  assert.ok(moved.indexOf('c0') > moved.indexOf('c1'), `a block is moved: ${moved}`);

  const code = phone.page.locator('[data-block-id=c1]');
  assert.equal(await code.locator('.code-header button').innerText(), '');
  assert.equal(await code.getByRole('button', { name: 'Ejecutar', exact: true }).count(), 1);
  assert.equal(await code.locator('.code-output').count(), 0);
  await phone.context.close();

  const tablet = await open({ width: 834, height: 1194 });
  await tablet.setup(3, 'ink');
  await tablet.one([300, 700], [300, 500]);
  const state = await tablet.read();
  assert.ok(state.strokes === 0 && state.top > 100, 'on a tablet a finger still scrolls');
  console.log('Finger ink passed: one finger draws and erases, two scroll, and blocks in wide rows are deleted, resized and moved by touch.');
} finally { await browser?.close(); process.kill(-server.pid); }
