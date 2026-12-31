import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
// The end of a rest sounds unless it is turned off, and more repetitions with the best weight are a record.
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5207', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
 browser = await chromium.launch();
 const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
 await page.addInitScript(() => {
  // The moment each note that was not cancelled sounded.
  window.rung = [];
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when) {
   const audio = this.context;
   setTimeout(() => { if (audio.state === 'running') window.rung.push(Date.now()); }, (when - audio.currentTime) * 1000);
   return start.call(this, when);
  };
 });
 await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {} } }));
 for (let i = 0; ; i++) { try { await page.goto('http://127.0.0.1:5207'); break; } catch (error) { if (i >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
 await page.locator('.app-frame').waitFor();
 await page.evaluate(async () => {
  const { useWorkspace } = await import('/src/store/useWorkspace.ts'), { useGymDraft } = await import('/src/gym/draft.ts');
  while (!useWorkspace.getState().hydrated) await new Promise((resolve) => setTimeout(resolve, 50));
  const log = (id, exerciseId, weight, reps, completed) => ({ exerciseId, sets: [{ id, weight, reps, completed }] });
  const exercises = (day, bench, pull, row, completed) => [log(`${day}a`, 'x-press-de-banca', 50, bench, completed), log(`${day}b`, 'x-dominadas', 0, pull, completed), log(`${day}c`, 'x-remo-con-barra', 40, row, completed)];
  const workouts = [{ id: 'old', title: 'Torso', startedAt: '2026-12-28T10:00:00Z', endedAt: '2026-12-28T11:00:00Z', exercises: exercises('old', 8, 8, 8, true) }];
  useWorkspace.setState({ workouts, activeView: 'gym', aiOpen: false });
  useGymDraft.getState().setWorkout({ id: 'w', title: 'Torso', startedAt: new Date().toISOString(), exercises: exercises('new', 10, 9, 8, false) });
 });
 const ticks = page.getByRole('checkbox');
 for (const index of [0, 1, 2]) await ticks.nth(index).click();
 assert.deepEqual(await page.locator('.gym-record-note').allInnerTexts(), ['Récord: 2 repeticiones más que tu mejor marca', 'Récord: 1 repetición más que tu mejor marca']);
 await page.screenshot({ path: join(shots, 'record-repeticiones.png') });

 // `during` runs while the rest of two seconds goes on. Returns how far from its end each note sounded.
 const rest = async (during = async () => {}) => {
  const end = await page.evaluate(async () => { window.rung = []; const { useGymDraft } = await import('/src/gym/draft.ts'); useGymDraft.getState().rest(2); return useGymDraft.getState().restUntil; });
  await during();
  await page.waitForTimeout(2900);
  return (await page.evaluate(() => window.rung)).map((at) => at - end);
 };
 const rings = (notes) => { assert.equal(notes.length, 2, `notes: ${notes}`); assert.ok(notes[0] > -150 && notes[0] < 400, `first note ${notes[0]} ms from the end`); };
 rings(await rest());
 // Also with the workout folded away, but not after skipping.
 assert.deepEqual(await rest(() => page.getByRole('button', { name: 'Saltar' }).click()), []);
 rings(await rest(() => page.getByRole('button', { name: 'Minimizar entrenamiento' }).click()));

 await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState({ activeView: 'settings' }));
 const sound = page.getByRole('button', { name: 'Sonido al acabar el descanso' });
 assert.equal(await sound.getAttribute('aria-pressed'), 'true');
 await sound.scrollIntoViewIfNeeded();
 await page.waitForTimeout(300);
 await page.screenshot({ path: join(shots, 'sonido-ajustes.png') });
 await sound.click();
 assert.deepEqual(await rest(), []);
 assert.equal(await page.evaluate(() => localStorage.getItem('notehub-rest-sound')), 'off');
 console.log('Records and rest sound passed: repetitions with the best weight and without added weight, sound on time, skipped, folded away and turned off.');
} finally { await browser?.close(); try { process.kill(-server.pid, 'SIGTERM'); } catch { /* already gone */ } }
