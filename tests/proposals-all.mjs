import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5187', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
 browser = await chromium.launch();
 const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
 await page.route('**/api/ai/status*', (route) => route.fulfill({ json: { providers: { openai: true }, models: { openai: 'gpt-5-mini' } } }));
 for (let attempt = 0; ; attempt++) {
  try { await page.goto('http://127.0.0.1:5187'); break; } catch (error) { if (attempt >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
 }
 await page.getByRole('button', { name: 'Abrir la IA' }).click();
 await page.locator('.ai-panel').waitFor();
 const setup = (count, deletion) => page.evaluate(async ({ count, deletion }) => {
  const { useWorkspace } = await import('/src/store/useWorkspace.ts');
  const threadId = useWorkspace.getState().createChatSession('global');
  for (const [role, content] of [['user', 'Crea unas tareas'], ['assistant', 'Aquí tienes las propuestas.']]) useWorkspace.getState().appendChatMessage(threadId, { id: crypto.randomUUID(), role, content, createdAt: Date.now() });
  const event = { id: 'event', title: 'Evento de prueba', start: '2026-10-02T09:00:00Z', end: '2026-10-02T10:00:00Z', color: 'green' };
  const task = (id, thread, title) => ({ id, threadId: thread, kind: 'task.create', title: `Crear ${title}`, description: 'Prueba', after: title, payload: { title }, status: 'pending', createdAt: 1 });
  const proposals = Array.from({ length: count }, (_, index) => task(`p${index}`, threadId, `Tarea ${index + 1}`));
  if (deletion) proposals.splice(1, 0, { id: 'delete', threadId, kind: 'calendar.delete', title: 'Eliminar evento', description: 'Prueba', before: event.title, after: 'Eliminar evento', payload: { eventId: event.id, expected: JSON.stringify(event) }, status: 'pending', createdAt: 1 });
  useWorkspace.setState({ tasks: [], calendarEvents: [deletion === 'changed' ? { ...event, title: 'Evento cambiado' } : event], pendingProposals: [...proposals, task('other', 'other-chat', 'Otro chat')] });
 }, { count, deletion });
 const read = () => page.evaluate(async () => {
  const { useWorkspace } = await import('/src/store/useWorkspace.ts');
  const { tasks, calendarEvents, pendingProposals } = useWorkspace.getState();
  return { tasks: tasks.map((item) => item.title).sort(), events: calendarEvents.length, status: Object.fromEntries(pendingProposals.map((item) => [item.id, item.status])) };
 });
 const approveAll = page.getByRole('button', { name: /^Aprobar las/ });
 const rejectAll = page.getByRole('button', { name: 'Rechazar todas', exact: true });

 await setup(1);
 await page.getByRole('button', { name: 'Aprobar', exact: true }).waitFor();
 assert.equal(await approveAll.count() + await rejectAll.count(), 0);

 await setup(3);
 await approveAll.waitFor();
 for (const name of ['Aprobar', 'Rechazar', 'Modificar']) assert.equal(await page.getByRole('button', { name, exact: true }).count(), 3);
 if (process.env.SHOT) { await approveAll.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT }); }
 await approveAll.click();
 assert.deepEqual(await read(), { tasks: ['Tarea 1', 'Tarea 2', 'Tarea 3'], events: 1, status: { p0: 'approved', p1: 'approved', p2: 'approved', other: 'pending' } });
 assert.equal(await page.locator('.proposal-queue').count(), 0);

 await setup(3);
 await rejectAll.click();
 assert.deepEqual(await read(), { tasks: [], events: 1, status: { p0: 'rejected', p1: 'rejected', p2: 'rejected', other: 'pending' } });

 // Deletions ask first; cancelling leaves everything untouched.
 await setup(2, 'same');
 page.once('dialog', (dialog) => dialog.dismiss());
 await approveAll.click();
 assert.deepEqual(await read(), { tasks: [], events: 1, status: { p0: 'pending', delete: 'pending', p1: 'pending', other: 'pending' } });
 page.once('dialog', (dialog) => dialog.accept());
 await approveAll.click();
 assert.deepEqual(await read(), { tasks: ['Tarea 1', 'Tarea 2'], events: 0, status: { p0: 'approved', delete: 'approved', p1: 'approved', other: 'pending' } });

 // A deletion whose target changed is held back for review while the rest is applied.
 await setup(2, 'changed');
 page.once('dialog', (dialog) => dialog.accept());
 await approveAll.click();
 assert.deepEqual(await read(), { tasks: ['Tarea 1', 'Tarea 2'], events: 1, status: { p0: 'approved', delete: 'pending', p1: 'approved', other: 'pending' } });
 await page.getByRole('button', { name: 'Revisar datos actuales' }).waitFor();
 console.log('Approve all / reject all OK');
} finally { await browser?.close(); server.kill(); }
