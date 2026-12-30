// Live check with the Claude Code signed in on this computer and invented data; it never touches a real workspace.
// Run: npx tsx tests/claude-live.ts   (uses a little of the subscription's quota)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readWorkspaceBlocks, readWorkspaceFiles, readWorkspaceSection, workspaceFileMap } from '../src/ai/retrieval';
import { currentTimeContext } from '../src/ai/currentTime';
import { updatedEvent, updatedTask } from '../src/ai/calendarUpdate';
import { noteSearchContext } from '../src/ai/noteSearchContext';
import type { AIContextItem, AIResponse } from '../src/ai/provider';
import type { WorkspaceStateData } from '../src/types';

const port = 8799;
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { stdio: 'ignore', env: { ...process.env, PORT: String(port), NOTEHUB_API_HOST: '127.0.0.1', NOTEHUB_CODEX_MAX_CONCURRENT: '10', NOTEHUB_REQUIRE_AUTH: 'false', NOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256: '' } });
const empty = { version: 1, projects: [], folders: [], notes: {}, calendarEvents: [], tasks: [], reminderTemplates: [], exercises: [], routines: [], workouts: [] } as unknown as WorkspaceStateData;
const full = { ...empty,
  calendarEvents: [{ id: 'event-a', title: 'Dentista inventado', start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:00:00.000Z', color: 'green' }, { id: 'event-b', title: 'Cena inventada', start: '2027-01-15T20:00:00.000Z', end: '2027-01-15T22:00:00.000Z', color: 'blue' }],
  tasks: [{ id: 'task-a', title: 'Recordatorio inventado', done: false, due: '2027-01-13T09:00:00.000Z', reminder: true, checklist: [] }],
} as WorkspaceStateData;

async function ask(question: string, data: WorkspaceStateData) {
  const context: AIContextItem[] = [currentTimeContext(new Date()), workspaceFileMap(data), { id: 'web-search-status', type: 'tool-status', content: 'Web search is off in this step. Only if the request needs current public information, return "searchWeb":true with an empty text and the next step will enable it.' }];
  const read = new Set<string>();
  const progress: string[] = [];
  let web = false;
  const started = Date.now();
  for (let round = 1; round <= 5; round++) {
    const response = await fetch(`http://127.0.0.1:${port}/api/ai/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'claude', features: ['calendar-update', 'note-search'], stream: true, messages: [{ role: 'user', content: question }], context, permissions: { web }, model: process.argv[2] }) });
    const events = (await response.text()).split('\n').filter((line) => line.startsWith('data:')).map((line) => JSON.parse(line.slice(5)));
    progress.push(...events.filter((event) => event.type === 'progress').map((event) => event.text));
    const last = events.at(-1);
    assert.equal(last?.type, 'result', JSON.stringify(last));
    const result = last.result as AIResponse;
    const sections = (result.readWorkspace ?? []).filter((section) => !read.has(section));
    if (sections.length) { sections.forEach((section) => { read.add(section); if (section !== 'profile') context.push(...readWorkspaceSection(data, section, question)); }); continue; }
    const wanted = [...(result.readFiles ?? []), ...(result.readBlocks ?? []), ...(result.searchNotes ?? []).map((query) => `buscar ${query}`)].filter((id) => !read.has(id));
    if (wanted.length) {
      wanted.forEach((id) => read.add(id));
      if (result.searchNotes?.length) context.push(noteSearchContext(data, result.searchNotes, {}).item);
      context.push(...readWorkspaceFiles(data, result.readFiles ?? []), ...readWorkspaceBlocks(data, result.readBlocks ?? []));
      continue;
    }
    if (result.searchWeb && !web) { web = true; context.push({ id: 'web-search-ready', type: 'tool-status', content: 'Web search is now available. Use it if current public information is needed.' }); continue; }
    console.log(JSON.stringify({ question, rounds: round, seconds: Math.round((Date.now() - started) / 1000), read: [...read], web, progress, text: result.text, proposals: result.proposals?.map(({ kind, payload }) => ({ kind, payload })) }, null, 1));
    return { result, progress, web, read: [...read] };
  }
  throw new Error('Claude kept asking for data.');
}

try {
  for (let attempt = 0; ; attempt++) {
    try { await fetch(`http://127.0.0.1:${port}/api/health`); break; } catch (error) { if (attempt > 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  const question = 'Puedes eliminar todos los recordatorios y eventos si es que los hay?';
  const titles = ['Clase 1', 'Clase 2', 'Clase 3', 'Clase 4', 'Clase 5', 'Clase 6', 'Ideas', 'Varios'];
  const library = { ...empty, projects: [{ id: 'uni', title: 'Universidad', emoji: '', context: [] }], notes: Object.fromEntries(titles.map((title, index) => [`note-${index}`, { id: `note-${index}`, title, emoji: '', projectId: 'uni', updatedAt: 1, strokes: [],
    blocks: [{ id: 'one', type: 'text', x: 0, y: 0, width: 1, height: 1, content: `<p>${index === 4 ? 'El profesor Imaginario dijo que la entrega del laboratorio de óptica es el 9 de febrero y vale un 35 %.' : `Contenido inventado número ${index} sobre temas generales.`}</p>` }] }])) } as unknown as WorkspaceStateData;
  const crowded = { ...empty, calendarEvents: Array.from({ length: 60 }, (_, index) => ({ id: `old-${index}`, title: index === 7 ? 'Revisión del coche inventado' : `Reunión ${index}`, start: new Date(2026, 2, 1 + index, 10).toISOString(), end: new Date(2026, 2, 1 + index, 11).toISOString(), color: 'green' })) } as unknown as WorkspaceStateData;
  const older = [['USER', 'Estoy preparando un viaje inventado a Oporto del 3 al 7 de abril con 600 € de presupuesto.'], ['ASSISTANT', 'Te propongo alojarte en Ribeira.'], ['USER', 'Mejor en Bonfim, y el presupuesto sube a 750 €. Soy alérgico al marisco.'], ['ASSISTANT', 'Anotado. Falta decidir el tren o el avión.']];
  const summarize = async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/ai/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'claude', purpose: 'summarize', messages: [{ role: 'user', content: 'Summarize the older part of the chat.' }], context: [{ id: 'older-messages', type: 'older-messages', content: older.map(([who, text]) => `[2026-12-01] ${who}: ${text}`).join('\n\n') }], model: process.argv[2] }) });
    const { text } = await response.json() as AIResponse;
    console.log(JSON.stringify({ summary: text }));
    return text;
  };
  const pastQuestion = '¿Cuántas cosas tuve en total en el calendario entre marzo y abril de 2026?';
  const checkPast = (answer: Awaited<ReturnType<typeof ask>>) => {
    assert.ok(answer.read.includes('calendar-past'), 'it asks for older entries when the question is about them');
    assert.match(answer.result.text, /\b60\b/);
  };
  if (process.argv[3] === 'past') {
    (await Promise.all([1, 2, 3].map(() => ask(pastQuestion, crowded)))).forEach(checkPast);
    console.log('Older entries check passed.');
    server.kill(); process.exit(0);
  }
  const [deletion, nothing, search, moved, reminder, found, past, summary] = await Promise.all([ask(question, full), ask(question, empty), ask('Busca en internet qué versión de Node.js es la LTS actual', empty),
    ask('Mueve el dentista al 14 de enero a las 17:00', full), ask('Pon el recordatorio inventado para el 20 de enero, todo el día, y añádele una lista con pan y leche', full), ask('¿Cuánto vale el laboratorio de óptica?', library),
    ask(pastQuestion, crowded), summarize()]);
  checkPast(past);
  for (const fact of [/Oporto/, /750/, /Bonfim/, /marisco/, /tren/]) assert.match(summary, fact);
  assert.deepEqual(moved.result.proposals?.map(({ kind }) => kind), ['calendar.update']);
  const event = updatedEvent(full.calendarEvents[0], moved.result.proposals![0].payload)!;
  assert.equal(new Date(event.start).getTime(), new Date(2027, 0, 14, 17).getTime());
  assert.equal(new Date(event.end).getTime() - new Date(event.start).getTime(), 3_600_000);
  assert.deepEqual(reminder.result.proposals?.map(({ kind }) => kind), ['task.update']);
  const task = updatedTask(full.tasks[0], reminder.result.proposals![0].payload)!;
  assert.equal(task.due, '2027-01-20');
  assert.deepEqual(task.checklist.map(({ text }) => text.toLowerCase()), ['pan', 'leche']);
  assert.match(found.result.text, /35/);
  assert.ok(found.read.some((id) => id.startsWith('buscar ')), 'it searches instead of opening every note');
  assert.ok(found.read.filter((id) => id.startsWith('note-')).length <= 2, 'it opens only the relevant note');
  assert.deepEqual(deletion.result.proposals?.map(({ kind, payload }) => `${kind}:${payload.eventId ?? payload.taskId}`).sort(), ['calendar.delete:event-a', 'calendar.delete:event-b', 'task.delete:task-a']);
  assert.equal(deletion.web, false);
  assert.ok(!deletion.progress.some((text) => /web/i.test(text)));
  assert.equal(nothing.result.proposals?.length ?? 0, 0);
  assert.ok(nothing.result.text.trim());
  assert.equal(search.web, true);
  assert.ok(search.progress.some((text) => /Buscando en la web: .{5}/.test(text)));
  console.log('Claude live check passed.');
} finally { server.kill(); }
