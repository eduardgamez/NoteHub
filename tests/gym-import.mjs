// Imports an invented Hevy file, pairs an exercise, imports it again and exports everything.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const row = (title, start, end, exercise, superset, index, type, rest) => `"${title}","${start}","${end}","","${exercise}",${superset},"",${index},"${type}",${rest}`;
const day = ['torso', '3 dic 2026, 18:05', '3 dic 2026, 19:10'], other = ['pierna', '1 dic 2026, 09:00', '1 dic 2026, 10:00'];
const invented = ['"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"',
  row(...day, 'Press de Banca (Barra)', 0, 0, 'warmup', '20,12,,,'), row(...day, 'Press de Banca (Barra)', 0, 1, 'normal', '62.5,8,,,8.5'), row(...day, 'Remo Marciano (Cable)', 0, 0, 'normal', '30,12,,,'),
  row(...day, 'Plancha', '', 0, 'normal', ',,,60,'), row(...other, 'Sentadilla (Barra)', '', 0, 'normal', '80,5,,,'), row(...other, 'Salto Lunar', '', 0, 'normal', ',15,,,')].join('\n');
const csv = process.env.HEVY_CSV ? await readFile(process.env.HEVY_CSV, 'utf8') : invented;
const file = { name: 'workouts.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) };
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
  const alerts = [], errors = [];
  page.on('dialog', (dialog) => { alerts.push(dialog.message()); void dialog.accept(); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {} } }));
  for (let i = 0; ; i++) { try { await page.goto('http://127.0.0.1:5197'); break; } catch (error) { if (i >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  await page.locator('.app-frame').waitFor();
  const store = () => page.evaluate(async () => { const { workouts, exercises } = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); return { workouts, exercises }; });
  // Loading the saved workspace would undo what is set before it ends.
  await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); while (!useWorkspace.getState().hydrated) await new Promise((resolve) => setTimeout(resolve, 50)); useWorkspace.setState({ activeView: 'gym', workouts: [] }); });
  // Import and export live in Settings; the workouts they add, in the gym history.
  const show = async (view) => {
    await page.evaluate(async (activeView) => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView }), view);
    if (view === 'gym') await page.getByRole('button', { name: 'Historial' }).click();
  };
  await show('settings');
  await page.getByRole('button', { name: 'Importar entrenos' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(shots, 'import-empty.png') });
  const input = page.getByLabel('Archivo de entrenos'), sheet = page.getByRole('dialog', { name: 'Importar entrenos' });
  await input.setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2') });
  await page.waitForTimeout(200);
  assert.match(alerts.pop(), /formato conocido/);

  await input.setInputFiles(file);
  await sheet.waitFor();
  assert.equal((await store()).workouts.length, 0, 'Nothing is saved before confirming');
  await page.screenshot({ path: join(shots, 'import-summary.png') });
  if (!process.env.HEVY_CSV) {
    await sheet.getByText('2 entrenos nuevos').waitFor();
    await sheet.getByRole('button', { name: 'Cambiar el ejercicio de Remo Marciano (Cable)' }).click();
    const picker = page.getByRole('dialog', { name: 'Elegir ejercicio' });
    await picker.getByLabel('Buscar ejercicios').fill('remo en máquina');
    await picker.getByRole('button', { name: /^Remo en máquina/ }).click();
    assert.equal(await picker.count(), 0);
  }
  await sheet.getByText('Reconocidos').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, 'import-paired.png') });
  await sheet.getByRole('button', { name: /^Importar/ }).click();
  await sheet.waitFor({ state: 'detached' });
  const first = await store();
  await page.getByRole('button', { name: 'Exportar entrenos' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(shots, 'import-buttons.png') });
  await show('gym');
  if (!process.env.HEVY_CSV) {
    assert.deepEqual(first.workouts.map((workout) => workout.exercises.map((log) => log.exerciseId)), [['x-press-de-banca', 'x-remo-en-maquina', 'x-plancha'], ['x-sentadilla', 'x-salto-lunar']]);
    assert.ok(first.exercises.some((exercise) => exercise.id === 'x-press-de-banca') && first.exercises.some((exercise) => exercise.name === 'Salto Lunar'));
    await page.getByRole('button', { name: /^torso/ }).click();
    await page.getByText('Superserie A').first().waitFor();
    await page.waitForTimeout(300); await page.screenshot({ path: join(shots, 'import-open.png') });
    await page.getByLabel('Nombre del entrenamiento').fill('torso B'); await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    assert.equal((await store()).workouts.find((workout) => workout.title === 'torso B').exercises[0].superset, 0);
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, 'import-history.png') });

  // The same file again adds nothing.
  await show('settings');
  await input.setInputFiles(file);
  await sheet.getByText('No hay entrenos nuevos').waitFor();
  assert.ok(await sheet.getByRole('button', { name: 'Importar', exact: true }).isDisabled());
  await sheet.getByRole('button', { name: 'Cancelar' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar entrenos' }).click();
  const saved = await download;
  assert.match(saved.suggestedFilename(), /^NoteHub-\d{4}-\d\d-\d\d\.csv$/);
  const text = await readFile(await saved.path(), 'utf8');
  assert.equal(text.split('\n')[0], csv.split('\n')[0]);
  assert.equal(text.trim().split('\n').length, csv.trim().split('\n').length);
  assert.deepEqual(errors, []);
  console.log(`Gym import passed: ${first.workouts.length} workouts.`);
} finally { await browser?.close(); process.kill(-server.pid); }
