import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5192', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
 browser = await chromium.launch();
 const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
 page.on('dialog', (dialog) => dialog.accept());
 await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {} } }));
 for (let i = 0; ; i++) { try { await page.goto('http://127.0.0.1:5192'); break; } catch (error) { if (i >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
 await page.locator('.app-frame').waitFor();
 const store = () => page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); const { routines, workouts, exercises } = useWorkspace.getState(); return { routines, workouts, exercises }; });
 await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'gym' }));
 await page.getByRole('heading', { name: 'Gimnasio', exact: true }).waitFor();
 assert.equal(await page.getByRole('button', { name: /^Empezar rutina/ }).count(), 0);

 // Routine built from the library; the built-in exercise joins the workspace only once saved.
 await page.getByRole('button', { name: 'Nueva rutina' }).click();
 const editor = page.getByRole('dialog', { name: 'Editar rutina' });
 await editor.getByLabel('Nombre de rutina').fill('Mi sesión');
 await editor.getByRole('button', { name: 'Añadir ejercicio' }).click();
 const picker = page.getByRole('dialog', { name: 'Añadir ejercicios' });
 await picker.getByLabel('Buscar ejercicios').fill('press de banca');
 await picker.getByRole('button', { name: /^Press de banca Pecho/ }).click();
 await picker.getByRole('button', { name: 'Añadir 1', exact: true }).click();
 assert.equal(await picker.count(), 0);
 await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
 assert.ok((await store()).exercises.some((exercise) => exercise.id === 'x-press-de-banca'));
 await page.screenshot({ path: join(shots, 'gym-desktop.png') });

 // Logging: values, completion, rest timer, set types, extra sets.
 await page.getByRole('button', { name: 'Empezar rutina Mi sesión' }).click();
 await page.getByLabel('Peso serie 1', { exact: true }).fill('32');
 await page.getByLabel('Repeticiones serie 1', { exact: true }).fill('10');
 await page.getByRole('checkbox', { name: 'Completar serie 1', exact: true }).click();
 const rest = page.getByRole('timer', { name: 'Descanso' });
 assert.match(await rest.locator('strong').innerText(), /^1:(30|29|28)$/);
 await rest.getByRole('button', { name: 'Añadir 15 segundos' }).click();
 assert.match(await rest.locator('strong').innerText(), /^1:4\d$/);
 await page.getByRole('button', { name: 'Tipo de serie 2' }).click();
 await page.getByRole('menuitem', { name: 'Calentamiento' }).click();
 assert.equal(await page.getByRole('button', { name: 'Tipo de serie 2' }).innerText(), 'C');
 await page.getByRole('button', { name: 'Añadir serie' }).click();
 assert.equal(await page.getByRole('checkbox').count(), 4);
 await page.getByRole('button', { name: 'Tipo de serie 4' }).click();
 await page.getByRole('menuitem', { name: 'Eliminar serie' }).click();
 assert.equal(await page.getByRole('checkbox').count(), 3);

 // The draft survives leaving the gym.
 await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'calendar' }));
 await page.locator('.calendar-view').waitFor();
 await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'gym' }));
 assert.equal(await page.getByLabel('Peso serie 1', { exact: true }).inputValue(), '32');
 assert.equal(await page.getByRole('checkbox', { name: 'Completar serie 1', exact: true }).getAttribute('aria-checked'), 'true');
 await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ aiOpen: false }));
 await page.setViewportSize({ width: 375, height: 800 });
 await page.screenshot({ path: join(shots, 'gym-session-mobile.png') });
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

 // Finishing keeps completed sets only and leaves the routine as planned.
 await page.getByRole('button', { name: 'Terminar', exact: true }).click();
 let saved = (await store()).workouts.at(-1);
 assert.equal(saved.title, 'Mi sesión');
 assert.deepEqual(saved.exercises[0].sets.map((set) => [set.weight, set.reps, set.completed]), [[32, 10, true]]);
 assert.ok(saved.endedAt);
 assert.equal((await store()).routines[0].exercises[0].targetSets, 3);
 assert.equal(await page.evaluate(() => localStorage.getItem('notehub-gym-draft-v1')), null);
 await page.getByText('1 × Press de banca').waitFor({ state: 'hidden' });
 await page.getByText('32×10').waitFor();
 await page.screenshot({ path: join(shots, 'gym-history-mobile.png') });

 // Next session shows the previous set and marks a heavier one as a record.
 await page.getByRole('button', { name: 'Repetir' }).click();
 assert.equal(await page.getByLabel('Peso serie 1', { exact: true }).inputValue(), '32');
 assert.equal(await page.locator('.gym-set.untouched').count(), 1);
 await page.getByLabel('Peso serie 1', { exact: true }).fill('35');
 assert.equal(await page.locator('.gym-cell small').innerText(), '32');
 await page.getByRole('checkbox', { name: 'Completar serie 1', exact: true }).click();
 await page.getByRole('button', { name: 'Terminar', exact: true }).click();
 assert.equal(await page.locator('.gym-pr').count(), 1);
 assert.equal(await page.locator('.gym-calendar-day.trained').count(), 1);
 assert.match(await page.getByRole('region', { name: 'Récords personales' }).innerText(), /35 kg × 10/);

 // Exercise detail and custom exercises.
 await page.getByRole('button', { name: 'Ejercicios', exact: true }).click();
 await page.getByLabel('Buscar ejercicios').fill('press de banca');
 await page.getByRole('button', { name: /^Press de banca Pecho/ }).click();
 await page.getByRole('heading', { name: 'Press de banca' }).waitFor();
 assert.equal(await page.locator('.gym-chart circle').count(), 2);
 await page.screenshot({ path: join(shots, 'gym-exercise-mobile.png') });
 await page.getByRole('button', { name: 'Volver a ejercicios' }).click();
 await page.getByLabel('Buscar ejercicios').fill('Remo raro');
 await page.getByRole('button', { name: 'Crear «Remo raro»' }).click();
 await page.getByRole('heading', { name: 'Remo raro' }).waitFor();
 assert.ok((await store()).exercises.some((exercise) => exercise.name === 'Remo raro'));
 await page.getByRole('button', { name: 'Entrenar', exact: true }).click();
 await page.screenshot({ path: join(shots, 'gym-mobile.png') });
 console.log('Gym passed: library routine, logging, set types, rest timer, draft survival, save, history, records, exercise detail and mobile width.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
