import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// The side panels follow the finger, stay closed past a quarter of the way, and come back otherwise.
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5196', '--strictPort'], { stdio: 'ignore' });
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
 await drag([200, 100], [200, 480]);
 await page.locator('.ai-panel').waitFor({ state: 'detached', timeout: 1500 });

 await page.locator('.app-tabs').getByRole('button', { name: 'Proyectos', exact: true }).tap();
 await page.locator('.project-list .project-item').first().tap();
 await page.locator('.project-page .tree-document').first().tap();
 await page.getByRole('button', { name: 'Abrir documentos', exact: true }).tap();
 await page.waitForTimeout(300);
 await drag([250, 600], [150, 600], false);
 assert.ok((await offset('.project-sidebar'))[0] < -60, 'the document list follows the finger');
 await touch('touchMove', 60, 600); await touch('touchEnd');
 await page.locator('.project-sidebar').waitFor({ state: 'detached', timeout: 1500 });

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
 console.log('Touch passed: AI sheet and document list follow the finger, and blocks are selected by tapping.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
