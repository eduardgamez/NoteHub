// Deletes, restores from the trash, and loads a downloaded copy, on a phone and on a computer.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5211', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  for (const [device, viewport] of [['iphone', { width: 390, height: 844 }], ['ordenador', { width: 1280, height: 850 }]]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2, locale: 'es-ES', timezoneId: 'Europe/Madrid', colorScheme: device === 'iphone' ? 'light' : 'dark' });
    const alerts = [], errors = [];
    page.on('dialog', (dialog) => { alerts.push(dialog.message()); void dialog.accept(); });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {} } }));
    for (let i = 0; ; i++) { try { await page.goto('http://127.0.0.1:5211'); break; } catch (error) { if (i >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
    await page.locator('.app-frame').waitFor();
    const run = (work) => page.evaluate(`(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); const s = useWorkspace.getState(); return (${work})(s); })()`);
    await run(`(s) => {
      const note = (id, title, projectId) => ({ id, title, emoji: '◇', projectId, updatedAt: 1, blocks: [], strokes: [] });
      s.addProject({ id: 'fis', title: 'Física', emoji: '⚛️', context: [] });
      s.addNote(note('n1', 'Ondas', 'fis')); s.addNote(note('n2', 'Óptica', 'fis')); s.addNote(note('n3', 'Lista de lecturas', 'personal'));
      s.addEvent({ id: 'e1', title: 'Dentista', start: '2027-01-12T10:00', end: '2027-01-12T11:00', color: 'green' });
      s.addWorkout({ id: 'w1', title: 'Torso', startedAt: '2026-12-29T18:00:00Z', endedAt: '2026-12-29T19:00:00Z', exercises: [] });
      s.setActiveView('settings');
    }`);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar datos actuales' }).click()]);
    const copy = await readFile(await download.path());
    await run(`(s) => { s.removeProject('fis'); s.removeNote('n3'); s.removeEvent('e1'); s.removeWorkout('w1'); s.setActiveView('settings'); }`);
    await page.getByRole('button', { name: /^Papelera/ }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(shots, `ajustes-${device}.png`) });
    await page.getByRole('button', { name: /^Papelera/ }).click();
    await page.locator('.trash-list > div').nth(3).waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shots, `papelera-${device}.png`) });
    await page.getByRole('button', { name: 'Restaurar Física' }).click();
    assert.equal(await page.locator('.trash-list > div').count(), 3);
    assert.deepEqual(await run(`(s) => [Boolean(s.notes.n1 && s.notes.n2), Boolean(s.notes.n3)]`), [true, false]);
    // What was deleted survives closing the app.
    await page.waitForTimeout(700); await page.reload(); await page.locator('.app-frame').waitFor();
    await run(`(s) => { s.renameNote('n1', 'Ondas y sonido'); s.setActiveView('trash'); }`);
    assert.equal(await page.locator('.trash-list > div').count(), 3);
    await page.getByRole('button', { name: 'Volver', exact: true }).click();
    const file = page.getByLabel('Archivo de la copia');
    await file.setInputFiles({ name: 'otra.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
    await page.waitForFunction(() => true); await page.waitForTimeout(200);
    assert.deepEqual(alerts, ['Este archivo no es una copia de NoteHub.']);
    const load = async () => { await file.setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer: copy }); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(400); };
    await load();
    assert.match(await page.getByRole('dialog').innerText(), /1 nota, 1 evento y 1 entreno/);
    await page.screenshot({ path: join(shots, `restaurar-${device}.png`) });
    await page.getByRole('dialog').getByRole('button', { name: 'Restaurar', exact: true }).click();
    assert.deepEqual(await run(`(s) => [s.notes.n1.title, s.notes.n3.title, s.calendarEvents.length, s.workouts.length]`), ['Ondas y sonido', 'Lista de lecturas', 1, 1]);
    await load();
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Restaurar', exact: true });
    assert.equal(await confirm.isDisabled(), true);
    await page.getByRole('button', { name: 'Volver también a la versión de la copia' }).click();
    await confirm.click(); await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.equal(await run(`(s) => s.notes.n1.title`), 'Ondas');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('Trash and restore: OK');
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* already closed */ } }
