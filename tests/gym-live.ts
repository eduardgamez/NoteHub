// Live check of the gym instructions with the Claude Code signed in on this computer and invented data.
// Run: npx tsx tests/gym-live.ts [model]   (uses a little of the subscription's quota)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { GymProposalError, prepareGymProposal, queryGym } from '../src/ai/gymAccess';
import { currentTimeContext } from '../src/ai/currentTime';
import { readWorkspaceSection, workspaceFileMap } from '../src/ai/retrieval';
import type { AIContextItem, AIResponse } from '../src/ai/provider';
import type { Workout, WorkspaceStateData } from '../src/types';

const port = 8798;
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { stdio: 'ignore', env: { ...process.env, PORT: String(port), NOTEHUB_API_HOST: '127.0.0.1', NOTEHUB_REQUIRE_AUTH: 'false', NOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256: '' } });
const day = 24 * 3600_000;
const workout = (index: number): Workout => {
  const start = Date.now() - (40 - index) * 3 * day;
  return { id: `w${index}`, title: 'Torso', routineId: 'torso', startedAt: new Date(start).toISOString(), endedAt: new Date(start + 3600_000).toISOString(), exercises: [{ exerciseId: 'x-press-de-banca', sets: [0, 1, 2].map((set) => ({ id: `${index}-${set}`, weight: 60 + Math.floor(index / 8) * 2.5, reps: 6, rir: 2, completed: true })) }, { exerciseId: 'x-remo-con-barra', sets: [{ id: `${index}-r`, weight: 50, reps: 10, completed: true }] }] };
};
const data = { version: 1, projects: [], folders: [], notes: {}, calendarEvents: [], tasks: [], reminderTemplates: [], exercises: [], routines: [{ id: 'torso', name: 'Torso', exercises: [{ exerciseId: 'x-press-de-banca', targetSets: 3, repRange: '6-8', restSeconds: 120 }, { exerciseId: 'x-remo-con-barra', targetSets: 1, repRange: '10' }] }], workouts: Array.from({ length: 40 }, (_, index) => workout(index)) } as unknown as WorkspaceStateData;

async function ask(question: string) {
  const context: AIContextItem[] = [currentTimeContext(new Date()), workspaceFileMap(data), { id: 'personal-profile', type: 'personal-profile', content: '(empty profile)' }];
  const readWorkoutIds = new Set<string>(), queries: unknown[] = [];
  for (let round = 1; round <= 6; round++) {
    const response = await fetch(`http://127.0.0.1:${port}/api/ai/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'claude', messages: [{ role: 'user', content: question }], context, permissions: {}, model: process.argv[2] }) });
    const result = await response.json() as AIResponse & { error?: string };
    assert.ok(response.ok, result.error);
    if (result.readWorkspace?.includes('gym') && !context.some((item) => item.type === 'gym-overview')) { context.push(...readWorkspaceSection(data, 'gym', question)); continue; }
    if (result.gymQueries?.length) { queries.push(...result.gymQueries); const answer = queryGym(data, result.gymQueries); context.push(...answer.items); answer.workoutIds.forEach((id) => readWorkoutIds.add(id)); continue; }
    try {
      const proposals = (result.proposals ?? []).map((proposal) => prepareGymProposal(data, proposal, { active: null, readWorkoutIds }));
      console.log(JSON.stringify({ question, rounds: round, queries, text: result.text, proposals: proposals.map(({ kind, title, after }) => ({ kind, title, after })) }, null, 1));
      return { queries, text: result.text, proposals };
    } catch (error) { if (!(error instanceof GymProposalError)) throw error; console.log('Sent back:', error.message); context.push({ id: `gym-proposal-${round}`, type: 'tool-status', content: `Your gym proposals were not accepted: ${error.message}` }); }
  }
  throw new Error('Claude did not finish.');
}

try {
  for (let attempt = 0; ; attempt++) { try { await fetch(`http://127.0.0.1:${port}/api/health`); break; } catch (error) { if (attempt > 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  const [progress, routine, fix] = await Promise.all([
    ask('¿Cómo ha ido mi progresión en press de banca desde que empecé?'),
    ask('Añade fondos en paralelas, 3 series de 8-12, al final de mi rutina Torso'),
    ask('En mi último entrenamiento me equivoqué: la tercera serie de press de banca fue de 4 repeticiones. Corrígelo'),
  ]);
  assert.ok((progress.queries as Array<{ view: string }>).every((query) => query.view !== 'workouts'));
  assert.match(progress.text, /70/);
  const added = routine.proposals[0].payload.routine as WorkspaceStateData['routines'][number];
  assert.deepEqual(added.exercises.map((item) => [item.exerciseId, item.targetSets]), [['x-press-de-banca', 3], ['x-remo-con-barra', 1], ['x-fondos-en-paralelas', 3]]);
  const fixed = fix.proposals[0].payload.workout as Workout;
  assert.equal(fixed.id, 'w39');
  assert.deepEqual(fixed.exercises.map((log) => log.sets.map((set) => [set.weight, set.reps, set.rir])), [[[70, 6, 2], [70, 6, 2], [70, 4, 2]], [[50, 10, undefined]]]);
  console.log('Gym live check passed.');
} finally { server.kill(); }
