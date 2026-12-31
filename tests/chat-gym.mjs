import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5194', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
 browser = await chromium.launch();
 const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
 await page.addInitScript(() => localStorage.setItem('notehub-ai-provider', 'openai'));
 await page.route('**/api/ai/status*', (route) => route.fulfill({ json: { providers: { openai: true }, models: { openai: 'gpt-5-mini' } } }));
 const answers = [], requests = [];
 await page.route('**/api/ai/complete', (route) => { requests.push(route.request().postDataJSON()); return route.fulfill({ json: { text: '', proposals: [], ...answers.shift() } }); });
 for (let attempt = 0; ; attempt++) {
  try { await page.goto('http://127.0.0.1:5194'); break; } catch (error) { if (attempt >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
 }
 await page.getByRole('button', { name: 'Abrir la IA' }).click();
 await page.locator('.ai-panel').waitFor();
 await page.evaluate(async () => {
  const { useWorkspace } = await import('/src/store/useWorkspace.ts');
  while (!useWorkspace.getState().hydrated) await new Promise((resolve) => setTimeout(resolve, 50));
  const workout = (id, startedAt, weight) => ({ id, title: 'Torso', startedAt, endedAt: startedAt, exercises: [{ exerciseId: 'x-press-de-banca', sets: [{ id: `${id}-s`, weight, reps: 5, completed: true }] }, { exerciseId: 'x-sentadilla', sets: [{ id: `${id}-q`, weight: 123, reps: 4, completed: true }] }] });
  // Reviewed today, so the daily memory review sends nothing of its own.
  useWorkspace.setState((state) => ({ routines: [], workouts: [workout('w1', '2026-11-02T10:00:00Z', 60), workout('w2', '2026-11-09T10:00:00Z', 65)], personalProfile: { ...state.personalProfile, lastReviewAt: Date.now() } }));
 });
 const send = async (text) => { await page.locator('.ai-panel textarea').fill(text); await page.getByRole('button', { name: 'Enviar', exact: true }).click(); };
 const last = (type) => requests.at(-1).context.filter((item) => item.type === type).map((item) => item.content);

 // One exercise is answered from its own rows; the other exercise of those workouts never reaches the AI.
 answers.push({ gymQueries: [{ view: 'progress', exercise: 'Press de banca' }] }, { text: 'Has pasado de 60 a 65 kg.' });
 await send('¿Cómo progreso en press banca?');
 await page.getByText('Has pasado de 60 a 65 kg.').waitFor();
 assert.equal(requests.length, 2);
 assert.equal(last('gym-overview').length, 1);
 assert.match(last('gym-data')[0], /2026-11-09 \| Press de banca \| 65/);
 assert.ok(!JSON.stringify(requests.at(-1).context).includes('123'));

 // A wrong proposal goes back to the AI, not to the user; the corrected one is saved once approved.
 requests.length = 0;
 const routine = (exercise) => ({ text: 'Te dejo la rutina para aprobar.', proposals: [{ kind: 'gym.routine.save', title: 'Crear rutina Torso A', description: 'Basada en tus últimos entrenamientos.', after: '', payload: { name: 'Torso A', exercises: [{ exercise, targetSets: 4, repRange: '6-8', restSeconds: 120 }, { exercise: 'Remo con barra', targetSets: 3, repRange: '8-10' }] } }] });
 answers.push({ readWorkspace: ['gym'] }, routine('Press marciano'), routine('Press de banca'));
 await send('Créame una rutina de torso');
 await page.getByText('Press de banca: 4 series · descanso 120 s').waitFor();
 assert.equal(requests.length, 3);
 assert.match(last('tool-status').join(), /Press marciano/);
 assert.equal(await page.getByRole('button', { name: 'Modificar', exact: true }).count(), 0);
 if (process.env.SHOT) { await page.locator('.proposal-actions').scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT }); }
 const routines = () => page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().routines);
 assert.equal((await routines()).length, 0);
 await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
 assert.deepEqual((await routines()).map((item) => [item.name, item.exercises.length]), [['Torso A', 2]]);
 assert.equal(await page.locator('.proposal-queue').count(), 0);
 // The whole history of an exercise goes to another in one approval.
 requests.length = 0;
 answers.push({ readWorkspace: ['gym'] }, { text: 'He preparado el cambio.', proposals: [{ kind: 'gym.exercise.move', title: 'Pasar sentadilla a hack', description: '', after: '', payload: { exercise: 'Sentadilla', to: 'Sentadilla hack' } }] });
 await send('Pasa mis sentadillas a sentadilla hack');
 await page.getByText('Sentadilla hack: 2 entrenos, 2 series').waitFor();
 assert.ok(requests[0].features.includes('gym-move'));
 if (process.env.SHOT_MOVE) { await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOT_MOVE }); }
 await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
 const moved = await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().workouts.map((workout) => workout.exercises.map((log) => log.exerciseId)));
 assert.deepEqual(moved, [['x-press-de-banca', 'x-sentadilla-hack'], ['x-press-de-banca', 'x-sentadilla-hack']]);
 console.log('Gym chat OK');
} finally { await browser?.close(); server.kill(); }
