import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const shots = process.env.NOTEHUB_SHOTS ?? tmpdir();
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
 browser = await chromium.launch();
 const page = await browser.newPage({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
 page.on('dialog', (dialog) => dialog.accept());
 await page.clock.install({ time: new Date('2026-12-30T18:00:00Z') });
 await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {} } }));
 for (let i = 0; ; i++) { try { await page.goto('http://127.0.0.1:5197'); break; } catch (error) { if (i >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
 await page.locator('.app-frame').waitFor();
 const setId = (exercise, index) => `${exercise}-${index}`;
 await page.evaluate(async () => {
  const { useWorkspace } = await import('/src/store/useWorkspace.ts'), { useGymDraft } = await import('/src/gym/draft.ts');
  const log = (exerciseId, weight) => ({ exerciseId, sets: [0, 1, 2, 3].map((index) => ({ id: `${exerciseId}-${index}`, weight, reps: 8, completed: false })) });
  useGymDraft.getState().setWorkout({ id: 'w', title: 'Torso', startedAt: new Date().toISOString(), exercises: [log('x-press-de-banca', 102.5), log('x-dominadas', 0)] });
  useWorkspace.setState({ activeView: 'gym', aiOpen: false });
 });
 const since = page.getByRole('timer', { name: 'Tiempo desde la última serie' });
 const tick = (exercise, index) => page.locator('.gym-exercise').nth(exercise).getByRole('checkbox').nth(index);
 const marks = (exercise) => page.locator('.gym-exercise').nth(exercise).locator('.gym-rest').allInnerTexts();
 await tick(0, 0).waitFor();
 assert.equal(await since.count(), 0);

 // The clock starts with the first set and restarts with each one; the rest stays written between them.
 const height = Math.round((await page.locator('.gym-exercise').first().boundingBox()).height);
 // Sets are ticked in order within an exercise; the next exercise does not wait.
 await tick(0, 1).click({ force: true });
 assert.equal(await tick(0, 1).getAttribute('aria-checked'), 'false');
 assert.equal(await tick(1, 0).getAttribute('aria-disabled'), null);
 await tick(0, 0).click();
 await page.clock.runFor(125_000);
 assert.match(await since.innerText(), /^2:0[4-7]$/);
 await tick(0, 1).click();
 assert.match(await since.innerText(), /^0:0[01]$/);
 assert.match((await marks(0)).join(), /^2:0[4-7]$/);
 await page.clock.runFor(725_000);
 await tick(0, 2).click();
 assert.match((await marks(0))[1], /^12:0[4-7]$/);
 assert.equal(Math.round((await page.locator('.gym-exercise').first().boundingBox()).height), height);
 // The countdown stays off.
 assert.equal(await page.getByRole('timer', { name: 'Descanso', exact: true }).count(), 0);

 // An added set does not inherit the time, and unticking takes the rest away.
 await page.getByRole('button', { name: 'Añadir serie' }).first().click();
 assert.equal((await marks(0)).length, 2);
 await tick(0, 2).click();
 assert.equal((await marks(0)).length, 1);
 await tick(0, 2).click();
 // Unticking an earlier one keeps the later ones, and it can be ticked again.
 await tick(0, 1).click();
 assert.equal(await tick(0, 2).getAttribute('aria-checked'), 'true');
 assert.equal(await tick(0, 3).getAttribute('aria-disabled'), 'true');
 await page.clock.runFor(1000);
 await tick(0, 1).click();
 assert.equal(await tick(0, 3).getAttribute('aria-disabled'), null);
 await page.clock.runFor(95_000);
 await tick(1, 0).click();
 await page.clock.runFor(95_000);
 await tick(1, 1).click();
 await page.clock.runFor(42_000);
 // A tick made on the widget counts from its own moment.
 await page.evaluate(async (itemId) => (await import('/src/native/workout.ts')).applyWorkoutAction({ id: 'n', targetId: 'workout:w', kind: 'check', itemId, done: true, at: Date.now() / 1000 - 10 }), setId('x-dominadas', 2));
 assert.match((await marks(1)).join(), /^1:3[4-7],1:3[4-7],0:3[2-4]$/);
 await page.screenshot({ path: join(shots, 'descanso-entreno.png') });
 assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
 // Nothing on the top bar is pushed out or cut.
 for (const part of ['.gym-session-time span', '.gym-since', '.gym-session-bar .gym-pill']) assert.ok(await page.locator(part).evaluate((item) => item.scrollWidth <= item.clientWidth + 1 && item.getBoundingClientRect().right <= innerWidth), part);

 // Neither exercise grows with its clocks: the first row with one is as tall as the last without.
 const rows = page.locator('.gym-exercise').nth(1).locator('.gym-set:not(.gym-set-head)');
 assert.equal(Math.round((await rows.first().boundingBox()).height), Math.round((await rows.nth(3).boundingBox()).height));
 console.log('Second exercise height:', (await page.locator('.gym-exercise').nth(1).boundingBox()).height);
 // The one between exercises stands over the first number of the second, inside its row, and the heading stays.
 assert.equal(await page.locator('.gym-exercise').nth(1).locator('.gym-set.completed').first().locator('.gym-rest').count(), 1);
 assert.equal(await page.locator('.gym-exercise').first().locator('.gym-set.completed').first().locator('.gym-rest').count(), 0);
 assert.equal(await page.locator('.gym-exercise').nth(1).locator('.gym-set-head span').first().innerText(), 'Serie');
 for (const theme of ['light', 'dark']) { await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme); await page.clock.runFor(1000); await page.screenshot({ path: join(shots, `descanso-${theme}.png`) }); }
 console.log('Exercise height with 5 sets:', height);

 // Saved with the workout and shown on opening it from the history.
 await page.getByRole('button', { name: 'Terminar', exact: true }).click();
 await page.locator('.gym-entry').click();
 await tick(0, 0).or(page.getByRole('button', { name: 'Eliminar serie 1' }).first()).first().waitFor();
 assert.equal((await marks(0)).length, 2);
 assert.match((await marks(1)).join(), /^1:3\d,1:3\d,0:3\d$/);
 await page.screenshot({ path: join(shots, 'descanso-historial.png') });
 await page.getByRole('button', { name: 'Añadir serie' }).first().click();
 assert.equal((await marks(0)).length, 2);
 console.log('Rest clocks passed: time since the last set, rest between sets, added and unticked sets, widget ticks, history, correction and mobile width.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
