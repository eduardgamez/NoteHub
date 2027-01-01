// Takes the README screenshots again, with invented data. Run it after changing how the app looks: node scripts/readme-screenshots.mjs
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
const out = process.env.NOTEHUB_SHOTS ?? 'docs/screenshots';
const url = 'http://127.0.0.1:5219';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5219', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-GB', timezoneId: 'Europe/Madrid', colorScheme: 'light' });
  await context.addInitScript(() => localStorage.setItem('notehub-language', 'en'));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.clock.install({ time: new Date('2026-10-14T10:20:00+02:00') });
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: { codex: true }, models: {} } }));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto(url); break; }
    catch (error) { if (attempt >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-frame').waitFor();
  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    while (!useWorkspace.getState().hydrated) await new Promise((resolve) => setTimeout(resolve, 50));
    const at = (day, time) => new Date(`2026-10-${String(day).padStart(2, '0')}T${time}:00+02:00`).toISOString();
    const event = (id, title, day, start, end, color, checklist) => ({ id, title, start: at(day, start), end: at(day, end), color, checklist });
    const items = (...titles) => titles.map((text, index) => ({ id: `${text}-${index}`, text, done: index === 0 }));
    // Two months of push, pull and leg days that get a little heavier.
    const days = [['Push day', [['x-press-de-banca', 60, 8], ['x-press-militar', 35, 8]]], ['Pull day', [['x-remo-con-barra', 55, 10], ['x-dominadas', 0, 8]]], ['Leg day', [['x-sentadilla', 80, 6], ['x-peso-muerto-rumano', 70, 8]]]];
    const workouts = [];
    for (let index = 0, date = new Date('2026-08-19T18:30:00+02:00'); date < new Date('2026-10-14T00:00:00+02:00'); index++, date = new Date(date.getTime() + (index % 3 ? 2 : index === 24 ? 1 : 3) * 86400000)) {
      const [title, exercises] = days[index % 3], gain = Math.floor(index / 3) * 2.5;
      workouts.push({ id: `w${index}`, title, startedAt: date.toISOString(), endedAt: new Date(date.getTime() + 62 * 60000).toISOString(), exercises: exercises.map(([exerciseId, weight, reps]) => ({ exerciseId, sets: [0, 1, 2].map((set) => ({ id: `w${index}-${exerciseId}-${set}`, weight: weight && weight + gain, reps, rir: 2, completed: true })) })) });
    }
    const block = (id, type, y, width, height, content, more) => ({ id, type, x: 0, y, width, height, content, ...more });
    const code = 'import numpy as np\n\nhours = np.array([1, 2, 3, 4, 5])\nscore = np.array([52, 58, 65, 70, 78])\n\nslope, start = np.polyfit(hours, score, 1)\nprint(f"{slope:.1f} points per hour")';
    const note = { id: 'regression', title: 'Linear regression', emoji: '', projectId: 'statistics', updatedAt: Date.now(), strokes: [], blocks: [
      block('title', 'text', 0, 700, 60, '<h1>Linear regression</h1>', { isTitle: true }),
      block('idea', 'text', 80, 700, 110, '<p>Fit a straight line to the data so that the squared errors are as small as possible.</p><p><mark>Key idea:</mark> the slope says how much <b>y</b> changes when <b>x</b> grows by one.</p>'),
      block('code', 'code', 210, 700, 290, code, { language: 'python', execution: { status: 'success', stdout: '6.4 points per hour\n', durationMs: 40 } }),
      block('todo', 'checklist', 520, 700, 170, JSON.stringify([['Read chapter 4', true], ['Solve exercises 1 to 6', true], ['Check the residuals', false], ['Prepare questions for the tutorial', false]].map(([text, done], index) => ({ id: `t${index}`, text, done })))),
    ] };
    useWorkspace.setState({
      projects: [{ id: 'statistics', title: 'Statistics', emoji: '', context: [] }], folders: [], notes: { regression: note }, activeNoteId: 'regression', workouts,
      calendarEvents: [event('e1', 'Statistics lecture', 14, '09:00', '10:30', 'blue'), event('e2', 'Project meeting', 14, '11:30', '12:30', 'purple', items('Share the draft', 'Agree on dates')), event('e3', 'Lunch with Alex', 14, '14:00', '15:00', 'amber'), event('e4', 'Push day', 14, '18:30', '19:45', 'green'), event('e5', 'Statistics lecture', 12, '09:00', '10:30', 'blue'), event('e6', 'Dentist', 13, '17:00', '17:45', 'amber'), event('e7', 'Statistics lecture', 16, '09:00', '10:30', 'blue')],
      tasks: [{ id: 'r1', title: 'Buy a birthday gift', done: false, due: at(14, '13:00'), reminder: true, checklist: items('Choose it', 'Wrap it', 'Write the card') }, { id: 'r2', title: 'Call home', done: false, due: at(17, '12:00'), reminder: true, checklist: [] }],
    });
    const store = useWorkspace.getState(), chat = store.createChatSession('global');
    store.finishMemoryReview(store.personalProfile);
    store.appendChatMessage(chat, { id: 'q', role: 'user', content: 'My statistics exam is on 28 October. Help me get ready.', createdAt: Date.now() });
    store.appendChatMessage(chat, { id: 'a', role: 'assistant', content: 'You have two free afternoons before the exam. In **Linear regression** you still have to check the residuals, so I would start there.\n\nI have prepared two study sessions.', createdAt: Date.now() });
    const study = (id, title, day) => ({ id, threadId: chat, kind: 'calendar.create', title, description: '', after: `${new Date(at(day, '16:00')).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, 16:00 to 18:00`, payload: { title, start: at(day, '16:00'), end: at(day, '18:00'), color: 'green' }, status: 'pending', createdAt: Date.now() });
    useWorkspace.setState({ pendingProposals: [study('p1', 'Study: residuals', 20), study('p2', 'Study: past exams', 26)], activeView: 'calendar', aiOpen: false });
  });
  const show = (state) => page.evaluate(async (value) => (await import('/src/store/useWorkspace.ts')).useWorkspace.setState(value), state);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const framer = await context.newPage();
  // Saves the screen with rounded corners, as WebP.
  const shoot = async (name) => {
    await page.clock.runFor(1500);
    await page.waitForTimeout(700);
    const data = (await page.screenshot()).toString('base64');
    const webp = await framer.evaluate(async (source) => {
      const image = new Image(); image.src = `data:image/png;base64,${source}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const draw = canvas.getContext('2d'), frame = new Path2D();
      frame.roundRect(1, 1, image.width - 2, image.height - 2, 60);
      draw.save(); draw.clip(frame); draw.drawImage(image, 0, 0); draw.restore();
      draw.strokeStyle = '#d5dad7'; draw.lineWidth = 2; draw.stroke(frame);
      return canvas.toDataURL('image/webp', 0.88).split(',')[1];
    }, data);
    await writeFile(join(out, `${name}.webp`), Buffer.from(webp, 'base64'));
  };
  await button('Day').click();
  // Scrolls so that the day shown starts a little before the lecture.
  await page.getByText('Statistics lecture').first().evaluate((element) => {
    let scroller = element.parentElement;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    scroller.scrollTop += element.getBoundingClientRect().top - 270;
  });
  await shoot('calendar');
  await show({ aiOpen: true });
  await page.getByText('Study: past exams').first().waitFor();
  await shoot('assistant');
  await show({ aiOpen: false, activeView: 'note', activeProjectId: 'statistics', activeNoteId: 'regression' });
  await shoot('note');
  await show({ activeView: 'gym' });
  await button('History').click();
  await shoot('history');
  await button('Exercises').click();
  await page.getByText('Bench press', { exact: true }).first().click();
  await shoot('exercise');
  await page.locator('.gym-icon').first().click();
  await button('Train').click();
  await page.evaluate(async () => {
    const { useGymDraft } = await import('/src/gym/draft.ts');
    const log = (exerciseId, weight, reps, done) => ({ exerciseId, sets: [0, 1, 2].map((set) => ({ id: `${exerciseId}-${set}`, weight, reps, rir: set < 2 ? 2 : 1, completed: set < done, completedAt: set < done ? new Date(Date.now() - (done - set) * 150000).toISOString() : undefined })) });
    useGymDraft.getState().setWorkout({ id: 'now', title: 'Push day', startedAt: new Date(Date.now() - 14 * 60000).toISOString(), exercises: [log('x-press-de-banca', 82.5, 8, 2), log('x-press-militar', 55, 8, 0), log('lateral-raise', 12, 12, 0)] });
    useGymDraft.getState().setExpanded(true);
    useGymDraft.getState().rest(74, 120);
  });
  await shoot('workout');
  console.log(`Screenshots saved in ${out}.`);
} finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* already closed */ } }
