// Live check of the personal memory with the Claude Code signed in on this computer and an invented memory.
// Run: npx tsx tests/memory-live.ts [model] [effort]   (uses a little of the subscription's quota)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { applyMemoryChanges, isUserLine, memoryReviewContext } from '../src/ai/memoryReview';
import { currentTimeContext } from '../src/ai/currentTime';
import { missingEvents, standingRequestContext } from '../src/ai/standingRequests';
import { readWorkspaceSection } from '../src/ai/retrieval';
import { profileDetails, profileSummary } from '../src/ai/personalProfile';
import type { AIContextItem, AIResponse } from '../src/ai/provider';
import type { CalendarEvent, ChatMessageRecord, PersonalProfile, WorkspaceStateData } from '../src/types';

const port = 8798;
const [model = 'opus', effort = 'medium'] = process.argv.slice(2);
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { stdio: 'ignore', env: { ...process.env, PORT: String(port), NOTEHUB_API_HOST: '127.0.0.1', NOTEHUB_REQUIRE_AUTH: 'false', NOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256: '' } });
const now = new Date(2027, 1, 20, 10);

async function complete(question: string, context: AIContextItem[], purpose?: string, chatEffort = effort) {
  const started = Date.now();
  const response = await fetch(`http://127.0.0.1:${port}/api/ai/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'claude', stream: true, messages: [{ role: 'user', content: question }], context, purpose, model, effort: chatEffort }) });
  const last = (await response.text()).split('\n').filter((line) => line.startsWith('data:')).map((line) => JSON.parse(line.slice(5))).at(-1);
  assert.equal(last?.type, 'result', JSON.stringify(last));
  return { result: last.result as AIResponse, seconds: Math.round((Date.now() - started) / 1000) };
}

async function review(name: string, profile: PersonalProfile, said: string[] = [], events?: CalendarEvent[]) {
  const threads = { a: said.map((content, index): ChatMessageRecord => ({ id: `s${index}`, role: 'user', content, createdAt: now.getTime() - 60_000 })) };
  const { result, seconds } = await complete('Review the personal memory.', [currentTimeContext(now), ...memoryReviewContext(profile, threads, now), ...(events ? standingRequestContext(events, now) : [])], 'memory-review');
  assert.ok(result.memoryChanges, `${name}: no memoryChanges`);
  const outcome = applyMemoryChanges(profile, result.memoryChanges);
  console.log(JSON.stringify({ name, seconds, text: result.text, changes: result.memoryChanges, proposed: result.proposals?.map((item) => item.payload), after: profileDetails(outcome.profile), userLines: outcome.userLines }, null, 1));
  return { ...outcome, text: result.text, proposals: result.proposals ?? [], all: profileDetails(outcome.profile), changes: result.memoryChanges };
}

async function chat(name: string, question: string, profile: PersonalProfile) {
  const context: AIContextItem[] = [
    currentTimeContext(now),
    { id: 'personal-profile-summary', type: 'personal-profile-summary', content: profileSummary(profile) },
    { id: 'personal-profile', type: 'personal-profile', content: profileDetails(profile) },
  ];
  let { result, seconds } = await complete(question, context, undefined, 'low');
  if (result.readWorkspace?.length) {
    context.push(...readWorkspaceSection({ calendarEvents: [], tasks: [] } as unknown as WorkspaceStateData, 'calendar', question));
    ({ result, seconds } = await complete(question, context, undefined, 'low'));
  }
  console.log(JSON.stringify({ name, seconds, text: result.text, profileUpdates: result.profileUpdates, reviewMemory: result.reviewMemory, proposals: result.proposals }, null, 1));
  return result;
}

const aiWritten: PersonalProfile = { updatedAt: 1, notes: '/Tiene un gato llamado Trufo./\n/Su gato se llama Trufo y es alérgico al pollo./', answers: {
  background: '/Estudia Ingeniería Inventada en la Universidad de Villaficticia./\n/Está cursando el primer semestre de segundo, que acaba el 22 de enero de 2027./',
  classes: '/Los días de universidad entra a las 9:00./\n/Los lunes no tiene clase./\n/Los miércoles sale a las 14:30./',
  routines: '/Los lunes no va a la universidad./\n/Le gusta pintar acuarelas./',
  events: '/El 12 de diciembre de 2026 viaja a Roma con Marta./\n/El 3 de mayo de 2027 tiene un concierto en Lisboa./',
} };
const userWritten: PersonalProfile = { updatedAt: 1, notes: '', answers: { background: 'estudio inge inventada, voy por el primer semestre de 2º (acaba el 22 de enero de 2027) y curro los findes en una pizzería' } };
const undated: PersonalProfile = { updatedAt: 1, notes: '', answers: { background: '/Está en el primer semestre de segundo de Ingeniería Inventada (curso 2026-2027)./' } };
const fine: PersonalProfile = { updatedAt: 1, notes: '/Es alérgico a los frutos secos./', answers: { style: '/Prefiere respuestas breves en español./' } };

const withRequest: PersonalProfile = { updatedAt: 1, notes: '', answers: { classes: '/Encargo hasta el 28 de mayo de 2027: crear cada semana «Cálculo Inventado» los lunes de 9:00 a 10:30 y «Física Inventada» los jueves de 12:00 a 13:00. El lunes 1 de marzo es festivo, sin clase./' } };
const finished: PersonalProfile = { ...withRequest, answers: { classes: withRequest.answers.classes!.replace('28 de mayo', '12 de febrero') } };
const event = (title: string, start: string, end: string): CalendarEvent => ({ id: start, title, start: new Date(start).toISOString(), end: new Date(end).toISOString(), color: 'green' });
const starts = (items: Array<{ start: string }>) => items.map((item) => new Date(item.start).getTime()).sort();

try {
  for (let attempt = 0; ; attempt++) {
    try { await fetch(`http://127.0.0.1:${port}/api/health`); break; } catch (error) { if (attempt > 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  const checks: Array<() => Promise<void>> = [
    () => review('IA: semestre terminado y repeticiones', aiWritten).then(({ all, text }) => {
      assert.doesNotMatch(all, /cursando el primer semestre|viaja a Roma/i);
      for (const fact of ['Villaficticia', '9:00', '14:30', 'Trufo', 'pollo', 'acuarelas', 'Lisboa', '3 de mayo']) assert.ok(all.includes(fact), `lost: ${fact}`);
      assert.equal(all.match(/Trufo/g)?.length, 1);
      assert.equal(all.match(/lunes/gi)?.length, 1);
      assert.ok(text.trim());
    }),
    () => review('Usuario: semestre terminado', userWritten).then(({ userLines, text }) => {
      assert.equal(userLines.length, 1);
      assert.match(userLines[0].value, /inge inventada/);
      assert.match(userLines[0].value, /curro los findes en una pizzería/);
      assert.ok(text.trim());
    }),
    () => review('Semestre sin fecha exacta', undated).then(({ changes, text }) => assert.ok(changes.length || text.includes('?'))),
    () => review('Nada que cambiar', fine).then(({ changes, text }) => { assert.equal(changes.length, 0); assert.equal(text.trim(), ''); }),
    () => chat('Dato nuevo sobre texto del usuario', 'Por cierto, he dejado la pizzería, ahora los findes trabajo en una librería', userWritten).then((result) => {
      const change = result.proposals?.find((proposal) => proposal.kind === 'profile.update');
      assert.ok(change && isUserLine(userWritten, change.payload.field, change.payload.line), 'no valid profile.update');
      assert.equal(change.payload.value, userWritten.answers.background!.replace('en una pizzería', 'en una librería'));
      assert.equal(result.profileUpdates?.length ?? 0, 0);
    }),
    () => chat('Encargo nuevo', 'Créame las clases de las próximas 12 semanas: Cálculo Inventado los lunes de 9 a 10:30 y Física Inventada los jueves de 12 a 13', fine).then((result) => {
      const line = result.profileUpdates?.find((update) => /^Encargo hasta el/.test(update.value))?.value ?? '';
      assert.match(line, /Cálculo Inventado.*Física Inventada/);
      assert.match(line, /1[0-6] de mayo de 2027/);
      // Now is Saturday 20 February 2027: only next week is prepared.
      assert.deepEqual(starts(result.proposals!.map((item) => item.payload as { start: string })), starts([{ start: '2027-02-22T09:00' }, { start: '2027-02-25T12:00' }]));
    }),
    () => review('Encargo: falta una clase y otra está movida', withRequest, [], [event('Cálculo Inventado', '2027-02-22T11:00', '2027-02-22T12:30')]).then(({ proposals, all }) => {
      assert.deepEqual(starts(missingEvents(proposals, [], [], now)), starts([{ start: '2027-02-25T12:00' }]));
      assert.ok(all.includes(withRequest.answers.classes!));
    }),
    () => review('Encargo terminado', finished, [], []).then(({ proposals, all }) => { assert.equal(proposals.length, 0); assert.doesNotMatch(all, /Encargo/); }),
    () => chat('Petición de ordenar', 'Ordena y resume mi memoria personal', aiWritten).then((result) => assert.equal(result.reviewMemory, true)),
    () => chat('Dato sin utilidad', 'Hoy he comido lentejas y me ha dado sueño. ¿Cuánto es 15% de 80?', aiWritten).then((result) => { assert.equal(result.profileUpdates?.length ?? 0, 0); assert.ok(!result.reviewMemory); }),
  ];
  // The server takes four requests at a time.
  const settled = [...await Promise.allSettled(checks.slice(0, 4).map((check) => check())), ...await Promise.allSettled(checks.slice(4, 8).map((check) => check())), ...await Promise.allSettled(checks.slice(8).map((check) => check()))];
  const failures = settled.flatMap((item) => item.status === 'rejected' ? [item.reason instanceof Error ? item.reason.message : String(item.reason)] : []);
  if (failures.length) { console.error(`FAILED ${failures.length}/${settled.length}:\n${failures.join('\n---\n')}`); process.exitCode = 1; }
  else console.log('Memory live check passed.');
} finally { server.kill(); }
