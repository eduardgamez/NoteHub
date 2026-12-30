import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// Dragging a block puts it where the person points: same document, same gestures, with mouse and finger.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore' });
let browser;
const failures = [];
// Heights in document pixels. Every block is a drawing so the geometry is exact.
const cases = [
  { name: 'free corner beside a taller column', rows: [[['a:200', 'b:200'], ['c:150']], [['d:120']]], drag: 'd', to: (at) => at('c', .5, 1, 0, 110), expect: [[['a', 'b'], ['c', 'd']]], slot: true },
  { name: 'free corner, at its far right edge', rows: [[['a:200', 'b:200'], ['c:150']], [['d:120']]], drag: 'd', to: (at) => at('c', 1, 1, -4, 110), expect: [[['a', 'b'], ['c', 'd']]], slot: true },
  { name: 'free corner, just past the edge of the block beside it', rows: [[['a:200', 'b:200'], ['c:150']], [['d:120']]], drag: 'd', to: (at) => at('b', 1, .5, 4), expect: [[['a', 'b'], ['c', 'd']]], slot: true },
  { name: 'free corner on the left', rows: [[['a:150'], ['b:200', 'c:200']], [['d:120']]], drag: 'd', to: (at) => at('a', .5, 1, 0, 110), expect: [[['a', 'd'], ['b', 'c']]], slot: true },
  { name: 'straight up by the handle, over the right column', rows: [[['a:200', 'b:200'], ['c:380']], [['d:120']]], drag: 'd', to: (at, handle) => ({ x: handle.x, y: at('c', .5, .8).y }), expect: [[['a', 'b'], ['c', 'd']]] },
  { name: 'right side of a tall column stacks, it does not open a column', rows: [[['a:200', 'b:200'], ['c:400']], [['d:120']]], drag: 'd', to: (at) => at('c', .85, .75), expect: [[['a', 'b'], ['c', 'd']]] },
  { name: 'beside the lower of two stacked blocks', rows: [[['a:200', 'b:200']], [['d:120']]], drag: 'd', to: (at) => at('b', .85, .5), expect: [[['a']], [['b'], ['d']]] },
  { name: 'beside the middle of three stacked blocks, on the left', rows: [[['a:200', 'b:200', 'c:200']], [['d:120']]], drag: 'd', to: (at) => at('b', .1, .5), expect: [[['a']], [['d'], ['b']], [['c']]] },
  { name: 'between two blocks of a column', rows: [[['a:200', 'b:200'], ['c:400']], [['d:120']]], drag: 'd', to: (at) => at('b', .9, .2), expect: [[['a', 'd', 'b'], ['c']]] },
  { name: 'a third column at the outer edge', rows: [[['a:200'], ['b:200']], [['d:120']]], drag: 'd', to: (at) => at('b', 1, .5, 20), expect: [[['a'], ['b'], ['d']]] },
  { name: 'a column between two columns', rows: [[['a:200'], ['b:200']], [['d:120']]], drag: 'd', to: (at) => at('a', 1, .5, 7), expect: [[['a'], ['d'], ['b']]] },
  { name: 'a new column only beside the lower pair when both columns line up', rows: [[['a:200', 'b:200'], ['c:200', 'e:200']], [['d:120']]], drag: 'd', to: (at) => at('b', 0, .5, -20), expect: [[['a'], ['c']], [['d'], ['b'], ['e']]] },
  { name: 'a whole new column when the columns do not line up', rows: [[['a:150', 'b:250'], ['c:250', 'e:150']], [['d:120']]], drag: 'd', to: (at) => at('b', 0, .5, -20), expect: [[['d'], ['a', 'b'], ['c', 'e']]] },
  { name: 'full width between two rows of columns', rows: [[['a:200'], ['b:200']], [['c:200'], ['e:200']], [['d:120']]], drag: 'd', to: (at) => at('e', .5, 0, 0, -7), expect: [[['a'], ['b']], [['d']], [['c'], ['e']]] },
  { name: 'under the last column of the document', rows: [[['d:120']], [['a:150'], ['b:200']]], drag: 'd', to: (at) => at('b', .5, 1, 0, 25), expect: [[['a'], ['b', 'd']]] },
  { name: 'full width at the end of the document', rows: [[['d:120']], [['a:150'], ['b:200']]], drag: 'd', to: (at) => at('b', .5, 1, 0, 90), expect: [[['a'], ['b']], [['d']]] },
  { name: 'from the upper right down beside the second block', rows: [[['a:200', 'b:200'], ['d:120']]], drag: 'd', to: (at) => at('b', 1, .5, 150), expect: [[['a']], [['b'], ['d']]] },
  { name: 'dropped on itself', rows: [[['a:200', 'b:200'], ['c:150', 'd:200']]], drag: 'd', to: (at) => at('d', .3, .6), expect: [[['a', 'b'], ['c', 'd']]], still: true },
  { name: 'barely moved', rows: [[['a:200']], [['d:200']], [['b:200']]], drag: 'd', to: (at, handle) => ({ x: handle.x - 3, y: handle.y + 9 }), expect: [[['a']], [['d']], [['b']]], still: true },
  { name: 'swapping two columns along the top', rows: [[['a:200']], [['b:200'], ['d:200']]], drag: 'd', to: (at, handle) => ({ x: at('b', 0, 0, -4).x, y: handle.y }), expect: [[['a']], [['d'], ['b']]] },
  { name: 'reordering inside a column by its handle', rows: [[['a:200', 'b:200', 'd:120'], ['c:200']]], drag: 'd', to: (at, handle) => ({ x: handle.x, y: at('b', .5, .3).y }), expect: [[['a', 'd', 'b'], ['c']]] },
  { name: 'out of a column into a full-width row', rows: [[['a:200'], ['b:150', 'd:200']], [['c:120']]], drag: 'd', to: (at) => at('c', .5, .8), expect: [[['a'], ['b']], [['c']], [['d']]] },
  { name: 'several blocks into a free corner', rows: [[['a:400'], ['b:100']], [['d:80']], [['e:80']]], drag: 'd', also: ['e'], to: (at) => at('b', .5, 1, 0, 150), expect: [[['a'], ['b', 'd', 'e']]], slot: true },
  { name: 'several side by side stay side by side in their new place', rows: [[['a:150']], [['b:150']], [['d:120'], ['e:120']]], drag: 'd', also: ['e'], to: (at) => at('b', .5, .15), expect: [[['a']], [['d'], ['e']], [['b']]] },
];
const visual = (rows) => rows.flatMap((row) => row.length === 1 ? row[0].map((id) => [[id]]) : [row]);
try {
  browser = await chromium.launch();
  const devices = [{ name: 'mouse', options: { viewport: { width: 1440, height: 1100 } } }, { name: 'tablet', touch: true, options: { viewport: { width: 1024, height: 1366 }, hasTouch: true, isMobile: true } }, { name: 'phone', touch: true, options: { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true } }];
  await Promise.all(devices.map(async (device) => {
    const context = await browser.newContext({ locale: 'es-ES', ...device.options });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => failures.push(`${device.name}: page error ${error.message}`));
    await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
    for (let attempt = 0; ; attempt++) {
      try { await page.goto('http://127.0.0.1:5197'); break; }
      catch (error) { if (attempt >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
    }
    await page.locator('.app-frame').waitFor();
    const cdp = device.touch ? await context.newCDPSession(page) : null;
    const pointer = device.touch
      ? { down: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }), move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }), up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
      : { down: async (x, y) => { await page.mouse.move(x, y); await page.mouse.down(); }, move: (x, y) => page.mouse.move(x, y), up: () => page.mouse.up() };
    const structure = () => page.locator('.document-block-row').evaluateAll((rows) => rows.slice(1).map((row) => [...row.children].map((column) => [...column.querySelectorAll('[data-block-id]')].map((block) => block.dataset.blockId))));
    for (const item of cases) {
      await page.evaluate(async ({ rows, drag, also }) => {
        const { useWorkspace } = await import('/src/store/useWorkspace.ts');
        const { makeBlock } = await import('/src/lib/blockFactory.ts');
        const state = useWorkspace.getState(), note = state.notes.sensitivity;
        const blocks = rows.flatMap((row, rowIndex) => row.flatMap((column, columnIndex) => column.map((entry) => { const [id, height] = entry.split(':'); return { ...makeBlock('drawing', 0, 0), id, height: Number(height), layoutGroupId: `row-${rowIndex}`, layoutColumnId: `column-${rowIndex}-${columnIndex}` }; })));
        useWorkspace.setState({ activeNoteId: note.id, activeProjectId: note.projectId, activeView: 'note', aiOpen: false, sidebarOpen: false, tool: 'select', selectedIds: also ? [drag, ...also] : [], activeBlockId: also ? null : drag, history: {}, notes: { ...state.notes, [note.id]: { ...note, strokes: [], blocks: [note.blocks.find((block) => block.isTitle), ...blocks] } } });
      }, { rows: item.rows, drag: item.drag, also: item.also });
      await page.waitForTimeout(60);
      const zoom = Number(await page.locator('.canvas-shell').getAttribute('data-document-scale'));
      const rects = await page.evaluate(() => { document.querySelector('.document-viewport').scrollTop = 0; return Object.fromEntries([...document.querySelectorAll('[data-block-id]')].map((element) => { const { left, top, width, height } = element.getBoundingClientRect(); return [element.dataset.blockId, { left, top, width, height }]; })); });
      const at = (id, fx, fy, dx = 0, dy = 0) => ({ x: Math.max(1, Math.min(device.options.viewport.width - 1, rects[id].left + rects[id].width * fx + dx * zoom)), y: rects[id].top + rects[id].height * fy + dy * zoom });
      const box = item.also ? await page.locator('.selection-bar .drag').boundingBox() : await page.locator(`[data-block-id="${item.drag}"] .reorder-handle`).boundingBox();
      const handle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const to = item.to(at, handle);
      await pointer.down(handle.x, handle.y);
      for (let step = 1; step <= 6; step++) await pointer.move(handle.x + (to.x - handle.x) * step / 6, handle.y + (to.y - handle.y) * step / 6);
      await page.waitForTimeout(60);
      const mark = await page.locator('.block-drop-mark').evaluateAll((marks) => marks.map((element) => { const { left, top, width, height } = element.getBoundingClientRect(); return { left, top, width, height, slot: element.classList.contains('slot') }; }));
      await pointer.up();
      await page.waitForTimeout(40);
      const result = visual(await structure());
      const label = `${device.name}: ${item.name}`;
      try {
        assert.deepEqual(result, visual(item.expect), label);
        assert.equal(mark.length, item.still ? 0 : 1, `${label}: preview shown`);
        assert.equal(Boolean(mark[0]?.slot), Boolean(item.slot), `${label}: preview fills the free corner`);
        const history = await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().history.sensitivity?.length ?? 0);
        assert.equal(history, item.still ? 0 : 1, `${label}: one undo step`);
        if (item.slot) {
          const placed = await page.locator(`[data-block-id="${item.drag}"]`).boundingBox();
          assert.ok(Math.abs(placed.x - mark[0].left) < 2 && Math.abs(placed.y - mark[0].top) < 2, `${label}: lands where the preview was`);
        }
      } catch (error) { failures.push(`${label}\n   got ${JSON.stringify(result)} expected ${JSON.stringify(visual(item.expect))} ${error.message.split('\n')[0]}`); }
    }
    // Holding a block taller than the screen at the bottom edge keeps scrolling, even over the block itself.
    await page.evaluate(async () => {
      const { useWorkspace } = await import('/src/store/useWorkspace.ts');
      const { makeBlock } = await import('/src/lib/blockFactory.ts');
      const note = useWorkspace.getState().notes.sensitivity;
      useWorkspace.setState({ selectedIds: [], activeBlockId: 'd', notes: { ...useWorkspace.getState().notes, sensitivity: { ...note, blocks: [note.blocks[0], { ...makeBlock('drawing', 0, 0), id: 'd', height: 4000 }, { ...makeBlock('drawing', 0, 0), id: 'a', height: 300 }] } } });
      document.querySelector('.document-viewport').scrollTop = 0;
    });
    await page.waitForTimeout(80);
    const handle = await page.locator('[data-block-id="d"] .reorder-handle').boundingBox();
    await pointer.down(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await pointer.move(device.options.viewport.width / 2, device.options.viewport.height - 20);
    await page.waitForTimeout(500);
    if (await page.locator('.document-viewport').evaluate((element) => element.scrollTop) < 100) failures.push(`${device.name}: does not scroll while dragging`);
    await pointer.up();
    await context.close();
  }));
  if (failures.length) throw new Error(`${failures.length} failed:\n${failures.join('\n')}`);
  console.log(`Block drop passed: ${cases.length} placements each with mouse, tablet and phone, with a preview that matches where the block lands.`);
} finally { await browser?.close(); server.kill('SIGTERM'); }
