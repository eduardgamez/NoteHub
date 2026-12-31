import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// The side panels follow the finger, stay closed past a quarter of the way, and come back otherwise.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5196', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
 browser = await chromium.launch();
 const context = await browser.newContext({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true, locale: 'es-ES' });
 const page = await context.newPage();
 await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {} } }));
 for (let i = 0; ; i++) { try { await page.goto('http://127.0.0.1:5196'); break; } catch (error) { if (i >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
 await page.locator('.app-frame').waitFor();
 const cdp = await context.newCDPSession(page);
 const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
 const drag = async (from, to, release = true) => {
  await touch('touchStart', ...from);
  for (let step = 1; step <= 8; step++) { await touch('touchMove', from[0] + (to[0] - from[0]) * step / 8, from[1] + (to[1] - from[1]) * step / 8); await page.waitForTimeout(25); }
  if (release) await touch('touchEnd');
 };
 const offset = (selector) => page.locator(selector).evaluate((element) => { const { e, f } = new DOMMatrix(getComputedStyle(element).transform); return [Math.round(e), Math.round(f)]; });

 await page.getByRole('button', { name: 'Abrir la IA', exact: true }).tap();
 await page.waitForTimeout(350);
 await drag([200, 100], [200, 220], false);
 assert.ok((await offset('.ai-panel'))[1] > 80, 'the sheet follows the finger');
 await touch('touchMove', 200, 130); await page.waitForTimeout(400); await touch('touchEnd');
 await page.waitForTimeout(350);
 assert.deepEqual(await offset('.ai-panel'), [0, 0]);
 await page.touchscreen.tap(200, 20); await page.waitForTimeout(350);
 assert.equal(await page.locator('.ai-panel:not([data-closing])').count(), 1, 'a tap above the sheet does not close it');
 await drag([200, 100], [200, 480]);
 await page.locator('.ai-panel').waitFor({ state: 'detached', timeout: 1500 });

 await page.locator('.app-tabs').getByRole('button', { name: 'Proyectos', exact: true }).tap();
 await page.locator('.project-list .project-item').first().tap();
 await page.locator('.project-page .tree-folder-row').first().tap();
 const folded = await page.locator('.project-page .tree-document').count();
 await page.locator('.project-page .tree-document').last().tap();
 await page.waitForTimeout(350);
 // What is being written is kept, and the project comes back as it was left.
 const writing = page.locator('.document-page .rich-block[contenteditable]').last();
 await writing.evaluate((element) => { element.focus(); element.append(' escrito al salir'); });
 await page.getByRole('button', { name: 'Volver al proyecto', exact: true }).tap();
 await page.locator('.project-layer').waitFor({ state: 'detached', timeout: 1500 });
 assert.equal(await page.locator('.project-page .tree-document').count(), folded);
 assert.ok(await page.evaluate(async () => { const { notes, activeNoteId } = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); return JSON.stringify(notes[activeNoteId]).includes('escrito al salir'); }), 'the text is saved on the way out');
 assert.equal(await page.evaluate(() => document.activeElement?.isContentEditable), false);
 await page.locator('.project-page .tree-document').last().tap();
 await page.waitForTimeout(350);
 // From the left edge the document follows the finger; short drags let it come back.
 await drag([6, 600], [120, 600], false);
 assert.ok((await offset('.project-layer'))[0] > 80, 'the document follows the finger');
 await touch('touchMove', 20, 600); await page.waitForTimeout(300); await touch('touchEnd');
 await page.waitForTimeout(300);
 assert.equal((await page.locator('.project-layer').boundingBox()).x, 0);
 await drag([6, 600], [300, 600]);
 await page.locator('.project-layer').waitFor({ state: 'detached', timeout: 1500 });
 await page.locator('.project-page .tree-folder-row').first().tap();
 await page.locator('.project-page .tree-document').first().tap();
 await page.waitForTimeout(350);

 // By touch: choose the first block from its own menu, then tap others to add or remove them.
 const blocks = page.locator('.document-page .canvas-block:not(.title-block)');
 await blocks.nth(0).tap({ position: { x: 30, y: 12 } });
 await blocks.nth(0).getByTitle('Seleccionar varios').tap();
 await blocks.nth(1).tap({ position: { x: 30, y: 12 } });
 const bar = page.getByRole('toolbar', { name: 'Bloques seleccionados' });
 await bar.getByText('2 bloques').waitFor();
 await blocks.nth(1).tap({ position: { x: 30, y: 12 } });
 await bar.getByText('1 bloque', { exact: true }).waitFor();
 await bar.getByRole('button', { name: 'Quitar la selección' }).tap();
 assert.equal(await bar.count(), 0);
 console.log('Touch passed: the AI sheet and the way back to the project follow the finger, and blocks are selected by tapping.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
