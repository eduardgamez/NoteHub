// Holding a project turns on the editing of the list; holding a folder or a document opens its options. Neither opens it on letting go.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5241', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, locale: 'es-ES' });
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) { try { await page.goto('http://127.0.0.1:5241'); break; } catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  await page.locator('.app-frame').waitFor(); await page.waitForTimeout(300);
  const touch = await page.context().newCDPSession(page);
  const press = async (row, { hold = 0, dx = 0, dy = 0 } = {}) => {
    const box = await row.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    const send = (type, along = 0) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * along, y: y + dy * along }] });
    await send('touchStart');
    if (dx || dy) for (let step = 1; step <= 8; step++) { await send('touchMove', step / 8); await page.waitForTimeout(20); }
    await page.waitForTimeout(hold); await send('touchEnd'); await page.waitForTimeout(450);
  };
  const view = () => page.locator('.project-workspace').getAttribute('data-view');
  const projects = async () => { await page.locator('.app-tabs button', { hasText: 'Proyectos' }).tap(); await page.waitForTimeout(400); };
  const project = page.locator('button.project-item').first(), editing = page.locator('.project-item.editing');

  await projects();
  await press(project, { dy: 60, hold: 600 }); assert.equal(await editing.count(), 0, 'scrolling does not edit');
  await press(project, { dx: -190, hold: 600 }); assert.equal(await view(), 'gym', 'swiping still changes tab');
  await projects(); assert.equal(await editing.count(), 0);
  await press(project, { hold: 650 }); assert.ok(await editing.count() > 0); assert.equal(await view(), 'projects');
  await page.screenshot({ path: join(shots, 'hold-project.png') });
  await page.getByRole('button', { name: 'Terminar de editar' }).tap();
  // The document to go on with has the menu it has in its project, and renaming it there keeps the page.
  await press(page.locator('.continue-note button'), { hold: 650 }); assert.equal(await view(), 'projects');
  assert.equal(await page.locator('.project-context-menu [role=menuitem]').count(), 4);
  await page.screenshot({ path: join(shots, 'hold-continue.png') });
  await page.locator('.project-context-menu [role=menuitem]', { hasText: 'Cambiar nombre' }).tap();
  await page.locator('.continue-note input:focus').waitFor(); await page.keyboard.type('Otro nombre');
  await page.screenshot({ path: join(shots, 'hold-continue-name.png') }); await page.keyboard.press('Enter');
  await page.locator('.continue-note button strong', { hasText: 'Otro nombre' }).waitFor(); assert.equal(await view(), 'projects');
  await project.tap(); await page.waitForTimeout(600);

  const tree = page.locator('.project-page');
  for (const [button, name, row] of [['Nueva carpeta', 'Carpeta', '.tree-folder-row'], ['Nuevo documento', 'Documento', '.tree-document']]) {
    await tree.getByRole('button', { name: button, exact: true }).tap();
    await tree.locator('.tree-draft-row input:focus').waitFor();
    await page.keyboard.type(name); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
    const back = page.getByRole('button', { name: 'Volver al proyecto' }); if (await back.isVisible()) { await back.tap(); await page.waitForTimeout(500); }
    const target = tree.locator(row, { hasText: name }).first();
    await press(target, { hold: 650 });
    assert.equal(await page.locator('.project-context-menu [role=menuitem]', { hasText: 'Eliminar' }).count(), 1);
    assert.equal(await tree.getAttribute('data-behind'), null, 'letting go does not open it');
    await page.screenshot({ path: join(shots, `hold-${button === 'Nueva carpeta' ? 'folder' : 'note'}.png`) });
    await page.locator('.project-context-menu [role=menuitem]', { hasText: 'Cambiar nombre' }).tap();
    await page.waitForTimeout(150); assert.equal(await tree.locator('.tree-draft-row input').inputValue(), name);
    await page.keyboard.press('Escape');
  }
  // The arrow, the buttons and the title stay in view on scrolling.
  for (let index = 0; index < 16; index++) { await tree.getByRole('button', { name: 'Nueva carpeta', exact: true }).tap(); await tree.locator('.tree-draft-row input:focus').waitFor(); await page.keyboard.type(`Otra ${index}`); await page.keyboard.press('Enter'); }
  const fixed = () => tree.locator('.project-sidebar-heading, h1').evaluateAll((all) => all.map((element) => element.getBoundingClientRect().y));
  await tree.evaluate((element) => { element.scrollTop = 0; }); const top = await fixed();
  await tree.evaluate((element) => { element.scrollTop = 9999; }); await page.waitForTimeout(150);
  await page.screenshot({ path: join(shots, 'project-scrolled.png') });
  assert.ok(await tree.evaluate((element) => element.scrollTop) > 100); assert.deepEqual(await fixed(), top);
  assert.deepEqual(errors, []);
  console.log('hold-edit ok');
} finally { await browser?.close(); server.kill(); }
