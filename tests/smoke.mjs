import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1'], { stdio: 'ignore' });
const api = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { stdio: 'ignore' });
const errors = [];

try {
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' });
  const page = await context.newPage();
  await page.route('**/api/ai/status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: { openai: false, anthropic: false, gemini: false }, models: { openai: 'gpt-5-mini', anthropic: 'claude-sonnet', gemini: 'gemini-flash' } }) }));
  await page.route('**/api/ai/*/models*', (route) => route.fulfill({ json: { models: [] } }));
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' && !message.text().includes('ERR_INTERNET_DISCONNECTED')) errors.push(`${message.text()} at ${message.location().url}`); });

  await page.goto('http://127.0.0.1:4173', { waitUntil: 'networkidle' });
  await page.locator('.app-frame').waitFor();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const check = (value, message) => { if (!value) throw new Error(message); };
  await page.locator('.week-calendar').waitFor();
  await page.locator('.ai-panel').waitFor();
  check(await page.locator('html').getAttribute('data-theme') === 'dark', 'System dark theme was not applied');
  await button('Ajustes').click();
  await button('Claro').click();
  check(await page.locator('html').getAttribute('data-theme') === 'light', 'Light theme was not applied');
  await page.reload({ waitUntil: 'networkidle' });
  check(await page.locator('html').getAttribute('data-theme') === 'light', 'Theme did not persist');

  // Documents
  await button('Abrir University').first().click();
  await page.locator('.title-block h1', { hasText: 'Sensitivity analysis' }).waitFor();
  await button('Cache memory').click();
  await page.locator('.title-block h1', { hasText: 'Cache memory' }).waitFor();
  await button('Sensitivity analysis').click();
  const initialBlocks = await page.locator('.canvas-block').count();
  await page.getByTitle('Texto', { exact: true }).click();
  await page.locator('.canvas-block').nth(initialBlocks).waitFor();
  await button('Cerrar la IA').click();
  await button('Abrir la IA').click();

  // Shift + click selects several blocks, which then go together to the AI, move or disappear.
  const ids = () => page.locator('.document-page [data-block-id]').evaluateAll((blocks) => blocks.map((block) => block.dataset.blockId));
  const before = await ids();
  const block = (index) => page.locator(`[data-block-id="${before[index]}"]`);
  await block(1).click({ modifiers: ['Shift'], position: { x: 8, y: 8 } });
  await block(2).click({ modifiers: ['Shift'], position: { x: 8, y: 8 } });
  const bar = page.getByRole('toolbar', { name: 'Bloques seleccionados' });
  await bar.getByText('2 bloques').waitFor();
  await page.locator('.ai-context-text', { hasText: '2 bloques' }).waitFor();
  const grip = await bar.getByRole('button', { name: 'Arrastrar para mover los bloques' }).boundingBox();
  await page.locator('.document-viewport').evaluate((element) => { element.scrollTop = element.scrollHeight; });
  const target = await block(before.length - 1).boundingBox();
  await page.mouse.move(grip.x + 20, grip.y + 20); await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height - 3, { steps: 8 }); await page.mouse.up();
  await page.waitForFunction((moved) => { const now = [...document.querySelectorAll('.document-page [data-block-id]')].map((item) => item.dataset.blockId); return now.at(-2) === moved[0] && now.at(-1) === moved[1]; }, [before[1], before[2]]);
  await bar.getByRole('button', { name: 'Eliminar los bloques' }).click();
  await page.waitForFunction((count) => document.querySelectorAll('.document-page [data-block-id]').length === count, before.length - 2);
  await page.getByTitle('Deshacer (⌘Z)').click(); await page.getByTitle('Deshacer (⌘Z)').click();
  await page.waitForFunction((order) => JSON.stringify([...document.querySelectorAll('.document-page [data-block-id]')].map((item) => item.dataset.blockId)) === JSON.stringify(order), before);

  // Projects
  await button('Proyectos').click();
  await button('Nuevo proyecto').click();
  await page.getByLabel('Símbolo del proyecto nuevo').fill('✧');
  await page.getByLabel('Nombre del proyecto nuevo').fill('Design test');
  await button('Crear').click();
  await button('Editar proyectos').click();
  await page.getByLabel('Nombre de Design test').fill('Renamed project');
  await button('Terminar de editar').click();
  await page.locator('.project-list').getByRole('button', { name: 'Abrir Renamed project' }).click();
  await page.getByText('Proyecto vacío').waitFor();
  await page.locator('.project-sidebar').click({ button: 'right', position: { x: 200, y: 500 } });
  await page.getByRole('menuitem', { name: 'Nuevo documento' }).click();
  await page.getByLabel('Nombre de la nota nueva').fill('First document');
  await page.getByLabel('Nombre de la nota nueva').press('Enter');
  await page.locator('.title-block h1', { hasText: 'First document' }).waitFor();
  await button('Proyectos').first().click();
  await button('Editar proyectos').click();
  page.once('dialog', (dialog) => dialog.accept());
  await button('Eliminar Renamed project').click();
  await page.getByLabel('Nombre de Renamed project').waitFor({ state: 'detached' });

  // Settings and search
  await button('Ajustes').click();
  await page.getByRole('button', { name: /^O OpenAI/ }).click();
  await page.getByLabel('Clave de OpenAI', { exact: true }).fill('e2e-key-that-is-never-sent');
  await button('Guardar clave').click();
  await page.getByText('Clave cifrada y guardada en este dispositivo.', { exact: true }).waitFor();
  await button('Buscar').click();
  await page.getByLabel('Buscar en las notas').fill('Cache memory');
  await page.locator('.search-results').getByRole('button', { name: /Cache memory/ }).first().click();
  await page.locator('.title-block h1', { hasText: 'Cache memory' }).waitFor();

  // Calendar and gym
  await button('Calendario').click();
  await button('Crear').click();
  const creation = page.getByRole('dialog', { name: 'Crear en el calendario' });
  await creation.getByRole('button', { name: 'Recordatorio', exact: true }).click();
  await creation.getByLabel('Título').fill('Calendar reminder check');
  await creation.getByLabel('Hora de momento').fill('12:00');
  await creation.getByRole('button', { name: 'Crear recordatorio' }).click();
  await button('Recordatorio: Calendar reminder check').click();
  await page.getByRole('dialog', { name: 'Editar recordatorio' }).getByRole('button', { name: 'Cerrar recordatorio' }).click();
  await button('Gimnasio').click();
  await page.getByRole('heading', { name: 'Gimnasio' }).waitFor();

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'networkidle' });
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await button('Abrir University').first().waitFor();
  await context.setOffline(false);

  await browser.close();
  if (errors.length) throw new Error(`Browser errors:\n${errors.join('\n')}`);
  console.log('Smoke test passed: home, projects, documents, AI, calendar, settings, selection of several blocks and offline PWA.');
} finally {
  server.kill('SIGTERM');
  api.kill('SIGTERM');
}
