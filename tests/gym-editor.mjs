import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5192', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
 browser = await chromium.launch();
 const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
 page.on('dialog', (dialog) => dialog.accept());
 await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {} } }));
 for (let i = 0; ; i++) { try { await page.goto('http://127.0.0.1:5192'); break; } catch (error) { if (i >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
 await page.locator('.app-frame').waitFor();
 const store = () => page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); const { routines, workouts, exercises } = useWorkspace.getState(); return { routines, workouts, exercises }; });
 // Loading the saved workspace would undo what is set before it ends.
 await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); while (!useWorkspace.getState().hydrated) await new Promise((resolve) => setTimeout(resolve, 50)); useWorkspace.setState({ activeView: 'gym' }); });
 await page.getByRole('heading', { name: 'Gimnasio', exact: true }).waitFor();
 assert.equal(await page.getByRole('button', { name: /^Empezar rutina/ }).count(), 0);

 // Routine built from the library; the built-in exercise joins the workspace only once saved.
 await page.locator('.gym-start', { hasText: 'Nueva rutina' }).click();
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
 // The empty bar is only a reminder while a weight is typed: noted once per exercise, never added.
 const base = page.getByLabel('Peso de la barra o la máquina vacía');
 assert.equal(await base.inputValue(), '');
 await base.click(); await page.keyboard.type('20');
 assert.equal((await store()).exercises.find((exercise) => exercise.id === 'x-press-de-banca').baseWeight, 20);
 await page.locator('.gym-base').getByRole('button', { name: 'Listo' }).click();
 assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Peso serie 1');
 await page.locator('.gym-base').getByText('Peso de la base').click();
 assert.ok(await base.evaluate((input) => input === document.activeElement));
 await page.getByLabel('Repeticiones serie 1', { exact: true }).fill('10');
 assert.equal(await base.count(), 0);
 await page.getByLabel('Peso serie 2', { exact: true }).click();
 assert.equal(await base.inputValue(), '20');
 assert.equal(await page.getByLabel('Peso serie 1', { exact: true }).inputValue(), '32');
 await page.getByLabel('Repeticiones serie 1', { exact: true }).click();
 const tick = page.getByRole('checkbox', { name: 'Completar serie 1', exact: true });
 const rest = page.getByRole('timer', { name: 'Descanso' });
 // No rest until one is chosen, at any point of the workout.
 await tick.click(); assert.equal(await tick.getAttribute('aria-checked'), 'true'); assert.equal(await rest.count(), 0);
 await tick.click();
 await page.getByRole('button', { name: 'Descanso', exact: true }).click();
 assert.equal(await page.getByLabel('Descanso del ejercicio').inputValue(), '0');
 await page.getByLabel('Descanso del ejercicio').selectOption('90');
 await page.getByRole('button', { name: 'Descanso', exact: true }).click();
 await tick.click();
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
 await page.getByLabel('Peso serie 2', { exact: true }).click();
 assert.equal(await base.inputValue(), '20');
 await page.locator('.gym-base').evaluate((label) => Promise.all(label.getAnimations().map((animation) => animation.finished)));
 // With the rest timer running and no keyboard on screen, one bar goes above the other.
 const edges = (selector) => page.locator(selector).evaluate((element) => { const { top, bottom, left, right } = element.getBoundingClientRect(); return { top, bottom, left, right }; });
 await page.waitForTimeout(300);
 assert.ok((await edges('.gym-base')).bottom <= (await edges('.gym-restbar')).top);
 await page.screenshot({ path: join(shots, 'gym-base-mobile.png') });
 // On the keyboard, from side to side and with no gap, wherever the page is scrolled.
 await page.evaluate(() => document.querySelector('.gym-base-dock').style.setProperty('--keyboard-room', '320px'));
 await page.waitForTimeout(300);
 assert.deepEqual(await edges('.gym-base').then(({ bottom, left, right }) => [bottom, left, right]), [480, 0, 375]);
 await page.screenshot({ path: join(shots, 'gym-base-keyboard.png') });
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

 // Finishing keeps completed sets only and leaves the routine as planned.
 await page.getByRole('button', { name: 'Terminar', exact: true }).click();
 let saved = (await store()).workouts.at(-1);
 assert.equal(saved.title, 'Mi sesión');
 assert.deepEqual(saved.exercises[0].sets.map((set) => [set.weight, set.reps, set.completed]), [[32, 10, true]]);
 assert.ok(saved.endedAt);
 assert.equal((await store()).routines[0].exercises[0].targetSets, 3);
 assert.equal(await page.evaluate(() => localStorage.getItem('notehub-gym-draft-v1')), null);
 // The history only says how many sets each exercise had; opening the workout shows them.
 const line = page.locator('.gym-entry-line');
 assert.deepEqual(await line.locator('> span:not(.gym-figure), > small').allInnerTexts(), ['Press de banca', '1 serie']);
 assert.equal(await page.getByRole('button', { name: 'Repetir' }).count(), 0);
 await page.screenshot({ path: join(shots, 'gym-history-mobile.png') });

 // Next session shows the previous set and marks a heavier one as a record.
 await page.locator('.gym-entry').click();
 assert.equal(await page.getByLabel('Peso serie 1', { exact: true }).inputValue(), '32');
 assert.equal(await page.getByLabel('Repeticiones serie 1', { exact: true }).inputValue(), '10');
 assert.equal(await page.getByRole('checkbox', { name: 'Completar serie 1', exact: true }).getAttribute('aria-checked'), 'true');
 await page.getByRole('button', { name: 'Cerrar entrenamiento' }).click();
 await page.getByRole('button', { name: 'Entrenar', exact: true }).click();
 await page.getByRole('button', { name: 'Empezar rutina Mi sesión' }).click();
 assert.equal(await page.getByLabel('Peso serie 1', { exact: true }).inputValue(), '32');
 assert.equal(await page.locator('.gym-set.untouched').count(), 3);
 await page.getByLabel('Peso serie 1', { exact: true }).fill('35');
 assert.equal(await page.locator('.gym-cell small').innerText(), '32');
 await page.getByRole('checkbox', { name: 'Completar serie 1', exact: true }).click();
 await page.getByRole('button', { name: 'Terminar', exact: true }).click();
 assert.equal(await page.locator('.gym-pr').count(), 1);
 assert.equal(await page.locator('.gym-calendar-day.trained').count(), 1);
 assert.match(await page.getByRole('region', { name: 'Récords personales' }).innerText(), /35 kg × 10/);

 // Exercise detail and custom exercises.
 await page.getByRole('button', { name: 'Ejercicios', exact: true }).click();
 assert.deepEqual((await page.locator('.gym-chips button').allInnerTexts()).slice(-2), ['Core', 'Glúteos']);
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
 await page.getByRole('button', { name: 'Volver a ejercicios' }).click();
 await page.getByRole('button', { name: 'Entrenar', exact: true }).click();
 assert.match(await page.locator('.gym-start').allInnerTexts().then((all) => all.join()), /Nueva rutina,Entrenamiento vacío/);
 await page.screenshot({ path: join(shots, 'gym-mobile.png') });
 // Body weight: given once on the exercise, counted in the total and carried to the next workout.
 await page.getByRole('button', { name: 'Entrenamiento vacío' }).click();
 const add = async (query, name) => { await page.getByRole('button', { name: 'Añadir ejercicio' }).click(); await picker.getByLabel('Buscar ejercicios').fill(query); await picker.getByRole('button', { name }).click(); await picker.getByRole('button', { name: 'Añadir 1', exact: true }).click(); };
 await add('dominada para biceps', /^Dominadas de bíceps/);
 await add('flexiones', /^Flexiones/);
 await page.getByLabel('Peso corporal').first().fill('75');
 assert.equal(await page.getByLabel('Peso corporal').nth(1).inputValue(), '75');
 await page.getByRole('checkbox', { name: 'Completar serie 1', exact: true }).first().click();
 assert.match(await page.locator('.gym-session-bar').innerText(), /600 kg/);
 await page.screenshot({ path: join(shots, 'gym-bodyweight-mobile.png') });
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
 await page.getByRole('button', { name: 'Terminar', exact: true }).click();
 assert.equal((await store()).workouts.at(-1).bodyweight, 75);

 // A finished workout can be corrected: title, date, duration, sets and exercises. Records follow.
 const before = (await store()).workouts;
 const first = before.find((workout) => workout.exercises[0].sets[0].weight === 32);
 const entry = page.locator(`[id="workout-${first.id}"]`);
 await entry.click();
 await page.getByLabel('Nombre del entrenamiento').fill('Corregido');
 await page.getByLabel('Fecha y hora').fill('2026-01-05T18:30');
 await page.getByLabel('Duración (min)').fill('55');
 await page.getByLabel('Peso serie 1', { exact: true }).fill('40');
 await page.getByRole('button', { name: 'Añadir serie' }).click();
 await page.getByLabel('Repeticiones serie 2', { exact: true }).fill('6');
 await add('dominadas', /^Dominadas de espalda/);
 await page.getByRole('button', { name: 'Tipo de serie 3' }).click();
 await page.getByRole('menuitem', { name: 'Eliminar serie' }).click();
 await page.screenshot({ path: join(shots, 'gym-edit-mobile.png') });
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
 await page.getByRole('button', { name: 'Guardar', exact: true }).click();
 const after = (await store()).workouts, fixed = after.find((workout) => workout.id === first.id);
 assert.equal(after.length, before.length);
 assert.equal(fixed.title, 'Corregido');
 assert.equal(fixed.startedAt, '2026-01-05T17:30:00.000Z');
 assert.equal(fixed.endedAt, '2026-01-05T18:25:00.000Z');
 assert.deepEqual(fixed.exercises.map((log) => log.sets.map((set) => [set.weight, set.reps, set.completed])), [[[40, 10, true], [40, 6, true]], [[0, 8, true], [0, 8, true]]]);
 assert.deepEqual(after.filter((workout) => workout.id !== first.id), before.filter((workout) => workout.id !== first.id));
 assert.equal(await page.locator('.gym-pr').count(), 0);
 assert.match(await page.getByRole('region', { name: 'Récords personales' }).innerText(), /40 kg × 10/);
 await page.screenshot({ path: join(shots, 'gym-corrected-mobile.png') });

 // Opening one only to look changes nothing, stops the clock and never makes it the workout in progress.
 await entry.click();
 await page.locator('[data-picture]').waitFor({ state: 'detached' });
 const time = page.locator('.gym-session-time strong');
 assert.equal(await time.innerText(), '55:00');
 await page.waitForTimeout(1200);
 assert.equal(await time.innerText(), '55:00');
 assert.equal(await page.evaluate(() => localStorage.getItem('notehub-gym-draft-v1')), null);
 assert.ok(await page.getByRole('button', { name: 'Guardar', exact: true }).isDisabled());
 await page.getByRole('button', { name: 'Cerrar entrenamiento' }).click();
 assert.deepEqual((await store()).workouts, after);

 // Changing a value and putting it back saves the same workout.
 await entry.click();
 await page.getByLabel('Peso serie 1', { exact: true }).first().fill('41');
 await page.getByLabel('Peso serie 1', { exact: true }).first().fill('40');
 await page.getByRole('button', { name: 'Guardar', exact: true }).click();
 assert.deepEqual((await store()).workouts, after);

 // The same exercise again in a routine and its workout: each one on its own.
 await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); useWorkspace.getState().upsertRoutine({ id: 'twice', name: 'Doble', exercises: [{ exerciseId: 'x-press-de-banca', targetSets: 2, repRange: '8' }] }); });
 await page.getByRole('button', { name: 'Entrenar', exact: true }).click();
 await page.getByRole('button', { name: 'Editar Doble' }).click();
 await editor.getByRole('button', { name: 'Añadir ejercicio' }).click();
 await picker.getByLabel('Buscar ejercicios').fill('press de banca');
 await picker.getByRole('button', { name: /^Press de banca Pecho/ }).click();
 await picker.getByRole('button', { name: 'Añadir 1', exact: true }).click();
 assert.equal(await editor.getByLabel('Series objetivo').count(), 2);
 // With the sets it already had here, and without asking for repetitions.
 assert.equal(await editor.getByLabel('Series objetivo').nth(1).inputValue(), '2');
 assert.equal(await editor.getByText('Reps', { exact: true }).count(), 0);
 await page.waitForTimeout(400); await page.screenshot({ path: join(shots, 'rutina-series.png') });
 await editor.getByLabel('Series objetivo').nth(1).fill('1');
 assert.equal(await editor.getByLabel('Series objetivo').first().inputValue(), '2');
 await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
 await page.getByRole('button', { name: 'Empezar rutina Doble' }).click();
 const twin = (index) => page.locator('.gym-exercise').nth(index);
 await add('press de banca', /^Press de banca Pecho/);
 assert.equal(await page.locator('.gym-exercise').count(), 3);
 await twin(1).getByLabel('Notas del ejercicio').fill('segunda');
 await twin(1).getByLabel('Peso serie 1', { exact: true }).fill('55');
 await twin(1).getByRole('checkbox').first().click();
 assert.equal(await twin(0).getByLabel('Notas del ejercicio').inputValue(), '');
 assert.equal(await twin(0).locator('.completed').count(), 0);
 await twin(1).getByRole('button', { name: 'Descanso', exact: true }).click();
 assert.equal(await page.locator('.gym-actions').count(), 1);
 await twin(1).getByRole('button', { name: /^Mover/ }).press('ArrowUp');
 assert.equal(await twin(0).locator('.gym-actions').count(), 1);
 assert.equal(await twin(0).getByLabel('Notas del ejercicio').inputValue(), 'segunda');
 await twin(1).getByRole('checkbox').first().click();
 await page.getByRole('button', { name: 'Terminar', exact: true }).click();
 const double = (await store()).workouts.at(-1);
 assert.deepEqual(double.exercises.map((log) => [log.exerciseId, log.sets.length, log.notes ?? '']), [['x-press-de-banca', 1, 'segunda'], ['x-press-de-banca', 1, '']]);
 assert.equal(await page.locator(`[id="workout-${double.id}"] .gym-entry-line`).count(), 2);
 await page.evaluate(async (id) => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); useWorkspace.getState().removeWorkout(id); useWorkspace.getState().removeRoutine('twice'); }, double.id);

 // From the open workout it can become a routine or be deleted.
 await entry.click();
 await page.getByRole('button', { name: 'Guardar como rutina' }).click();
 await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
 assert.deepEqual((await store()).routines.map((routine) => routine.name), ['Mi sesión', 'Corregido']);
 await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
 assert.equal(await entry.count(), 0);
 assert.deepEqual((await store()).workouts, after.filter((workout) => workout.id !== first.id));
 console.log('Gym passed: body weight, corrected workouts, library routine, logging, set types, rest timer, draft survival, save, history, records, exercise detail and mobile width.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
