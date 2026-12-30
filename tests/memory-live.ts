// Live check of the personal memory with the Claude Code signed in on this computer and an invented memory.
// Run: npx tsx tests/memory-live.ts [model] [effort] [only checks whose name matches this]   (uses a little of the subscription's quota)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { applyMemoryChanges, isUserLine, memoryReviewContext } from '../src/ai/memoryReview';
import { isSettingLine } from '../src/ai/memorySettings';
import { currentTimeContext } from '../src/ai/currentTime';
import { assistantContext } from '../src/ai/assistantSettings';
import { missingEvents, repeatingEvents, standingRequestContext } from '../src/ai/standingRequests';
import { readWorkspaceSection } from '../src/ai/retrieval';
import { profileDetails, profileSummary } from '../src/ai/personalProfile';
import type { AIContextItem, AIMessage, AIResponse } from '../src/ai/provider';
import type { CalendarEvent, ChatMessageRecord, PersonalProfile, WorkspaceStateData } from '../src/types';

const port = 8798;
const [model = 'opus', effort = 'medium'] = process.argv.slice(2);
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { stdio: 'ignore', env: { ...process.env, PORT: String(port), NOTEHUB_API_HOST: '127.0.0.1', NOTEHUB_REQUIRE_AUTH: 'false', NOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256: '' } });
const now = new Date(2027, 1, 20, 10);

async function complete(question: string, context: AIContextItem[], purpose?: string, chatEffort = effort, before: AIMessage[] = []) {
  const started = Date.now();
  const response = await fetch(`http://127.0.0.1:${port}/api/ai/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'claude', stream: true, messages: [...before, { role: 'user', content: question }], context, purpose, model, effort: chatEffort }) });
  const last = (await response.text()).split('\n').filter((line) => line.startsWith('data:')).map((line) => JSON.parse(line.slice(5))).at(-1);
  assert.equal(last?.type, 'result', JSON.stringify(last));
  return { result: last.result as AIResponse, seconds: Math.round((Date.now() - started) / 1000) };
}

async function review(name: string, profile: PersonalProfile, said: string[] = [], events?: CalendarEvent[], repeating: string[] = []) {
  const threads = { a: said.map((content, index): ChatMessageRecord => ({ id: `s${index}`, role: 'user', content, createdAt: now.getTime() - 60_000 })) };
  const { result, seconds } = await complete('Review the personal memory.', [currentTimeContext(now), assistantContext(profile.assistant, now), ...memoryReviewContext(profile, threads, now, isSettingLine), ...(events ? standingRequestContext(events, now) : []), ...(repeating.length ? [{ id: 'repeating', type: 'repeating-events', content: repeating.join('\n') }] : [])], 'memory-review');
  assert.ok(result.memoryChanges, `${name}: no memoryChanges`);
  const outcome = applyMemoryChanges(profile, result.memoryChanges);
  console.log(JSON.stringify({ name, seconds, text: result.text, changes: result.memoryChanges, suggested: result.suggested, proposed: result.proposals?.map((item) => item.payload), after: profileDetails(outcome.profile), userLines: outcome.userLines }, null, 1));
  return { ...outcome, text: result.text, suggested: result.suggested, proposals: result.proposals ?? [], all: profileDetails(outcome.profile), changes: result.memoryChanges };
}

async function chat(name: string, question: string, profile: PersonalProfile, before: AIMessage[] = [], calendarEvents: CalendarEvent[] = []) {
  const context: AIContextItem[] = [
    currentTimeContext(now),
    { id: 'personal-profile-summary', type: 'personal-profile-summary', content: profileSummary(profile) },
    { id: 'personal-profile', type: 'personal-profile', content: profileDetails(profile) },
    assistantContext(profile.assistant, now),
  ];
  let { result, seconds } = await complete(question, context, undefined, 'low', before);
  if (result.readWorkspace?.length) {
    context.push(...readWorkspaceSection({ calendarEvents, tasks: [] } as unknown as WorkspaceStateData, 'calendar', question));
    ({ result, seconds } = await complete(question, context, undefined, 'low', before));
  }
  console.log(JSON.stringify({ name, seconds, text: result.text, profileUpdates: result.profileUpdates, reviewMemory: result.reviewMemory, settings: result.settings, suggested: result.suggested, proposals: result.proposals }, null, 1));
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
const timetable: PersonalProfile = { updatedAt: 1, notes: '', answers: { classes: '/Este semestre tiene Cálculo Inventado los lunes de 9:00 a 10:30 y Física Inventada los jueves de 12:00 a 13:00, hasta el 28 de mayo de 2027./' } };
const finished: PersonalProfile = { ...withRequest, answers: { classes: withRequest.answers.classes!.replace('28 de mayo', '12 de febrero') } };
const event = (title: string, start: string, end: string): CalendarEvent => ({ id: start, title, start: new Date(start).toISOString(), end: new Date(end).toISOString(), color: 'green' });
const swimming = ['02-02', '02-09', '02-16'].map((day) => event('Piscina', `2027-${day}T19:00`, `2027-${day}T20:00`));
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
      // Now is Saturday 20 February 2027: two more weeks are prepared by default.
      assert.deepEqual(starts(result.proposals!.map((item) => item.payload as { start: string })), starts(['2027-02-22T09:00', '2027-02-25T12:00', '2027-03-01T09:00', '2027-03-04T12:00'].map((start) => ({ start }))));
    }),
    () => review('Encargo: falta una clase y otra está movida', withRequest, [], [event('Cálculo Inventado', '2027-02-22T11:00', '2027-02-22T12:30')]).then(({ proposals, all }) => {
      assert.deepEqual(starts(missingEvents(proposals, [], [], now)), starts([{ start: '2027-02-25T12:00' }, { start: '2027-03-04T12:00' }]));
      assert.ok(all.includes(withRequest.answers.classes!));
    }),
    () => review('Encargo terminado', finished, [], []).then(({ proposals, all }) => { assert.equal(proposals.length, 0); assert.doesNotMatch(all, /Encargo/); }),
    () => review('Horario sin encargo: lo ofrece', timetable).then(({ text, suggested, proposals }) => { assert.match(text, /\?/); assert.ok(suggested); assert.equal(proposals.length, 0); }),
    () => review('Horario ya ofrecido: no insiste', { ...timetable, assistant: { suggested: ['clases de Cálculo Inventado y Física Inventada'] } }).then(({ text, suggested }) => { assert.equal(text.trim(), ''); assert.ok(!suggested); }),
    () => chat('Horario contado en el chat', 'Este semestre tengo Cálculo Inventado los lunes de 9 a 10:30, hasta el 28 de mayo', fine).then((result) => { assert.match(result.text, /\?/); assert.ok(result.suggested); assert.equal(result.proposals?.length ?? 0, 0); }),
    () => review('Rutina solo en el calendario', fine, [], undefined, repeatingEvents(swimming, now)).then(({ text, suggested, proposals }) => { assert.match(text, /\?/); assert.match(suggested ?? '', /piscina/i); assert.equal(proposals.length, 0); }),
    () => chat('Rutina vista al leer el calendario', '¿Qué días fui a la piscina este mes?', fine, [], swimming).then((result) => { assert.match(result.suggested ?? '', /piscina/i); assert.equal(result.proposals?.length ?? 0, 0); }),
    () => chat('Cambio de antelación ya guardada', 'Prepárame los eventos que se repiten con 4 semanas', { ...withRequest, notes: '/Antelación de los eventos que se repiten: 3 semanas./', assistant: { weeksAhead: 3 } }).then((result) => { assert.equal(result.settings?.weeksAhead, 4); assert.equal(result.proposals?.filter((item) => item.kind === 'profile.update').length ?? 0, 0); assert.ok(!result.profileUpdates?.some((item) => /antelación/i.test(item.value))); }),
    () => chat('Respuesta sobre la antelación', 'mejor 3', withRequest, [{ role: 'assistant', content: '¿Con cuántas semanas de antelación quieres que te prepare los eventos que se repiten? Si no me dices nada, serán 2.' }]).then((result) => assert.deepEqual(result.settings, { weeksAhead: 3 })),
    () => chat('Frecuencia de limpieza', 'Pregúntame por borrar eventos viejos solo una vez al mes', fine).then((result) => assert.ok([28, 30, 31].includes(result.settings?.cleanupEveryDays ?? 0))),
    () => chat('Petición de ordenar', 'Ordena y resume mi memoria personal', aiWritten).then((result) => assert.equal(result.reviewMemory, true)),
    () => chat('Dato sin utilidad', 'Hoy he comido lentejas y me ha dado sueño. ¿Cuánto es 15% de 80?', aiWritten).then((result) => { assert.equal(result.profileUpdates?.length ?? 0, 0); assert.ok(!result.reviewMemory); }),
  ];
  // The server takes four requests at a time.
  const only = process.argv[4] ? new RegExp(process.argv[4]) : null;
  const chosen = checks.filter((check) => !only || only.test(check.toString().replace(/\\x(..)/g, (_, code) => String.fromCharCode(parseInt(code, 16)))));
  assert.ok(chosen.length, 'No check matches that name.');
  const settled: Array<PromiseSettledResult<void>> = [];
  for (let next = 0; next < chosen.length; next += 4) settled.push(...await Promise.allSettled(chosen.slice(next, next + 4).map((check) => check())));
  const failures = settled.flatMap((item) => item.status === 'rejected' ? [item.reason instanceof Error ? item.reason.message : String(item.reason)] : []);
  if (failures.length) { console.error(`FAILED ${failures.length}/${settled.length}:\n${failures.join('\n---\n')}`); process.exitCode = 1; }
  else console.log('Memory live check passed.');
} finally { server.kill(); }
