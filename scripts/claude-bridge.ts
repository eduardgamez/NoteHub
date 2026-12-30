// Runs on the owner's Mac. It dials out to the NoteHub broker, waits for requests and answers them with
// the installed Claude Code, which uses its own login. It opens no port and never reads Claude credentials.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ClaudeJob, ClaudeJobEvent } from '../server/claudeBridge';
import { claudeAvailable, completeWithClaude } from '../server/claudeCode';

const configPath = process.env.NOTEHUB_CLAUDE_BRIDGE_CONFIG ?? join(homedir(), '.config', 'notehub', 'claude-bridge.json');
const { origin, token } = JSON.parse(readFileSync(configPath, 'utf8')) as { origin: string; token: string };
if (!/^https:\/\//.test(origin) && !/^http:\/\/127\.0\.0\.1(:|$)/.test(origin)) throw new Error('The NoteHub broker must use HTTPS.');
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let signedIn = false;
let checkedAt = 0;
function checkSignIn() {
  // Checking starts a process, so a healthy login is only confirmed again every five minutes.
  if (!signedIn || Date.now() - checkedAt > 300_000) { signedIn = claudeAvailable(); checkedAt = Date.now(); }
  return signedIn;
}

async function send(id: string, event: ClaudeJobEvent) {
  const attempts = event.type === 'result' || event.type === 'error' ? 4 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${origin}/api/ai/claude/bridge/${id}`, { method: 'POST', headers, body: JSON.stringify(event), signal: AbortSignal.timeout(20_000) });
      if (response.status < 500) return response.ok;
    } catch { /* The connection may come back; retried below. */ }
    if (attempt >= attempts) return false;
    await wait(attempt * 1000);
  }
}

async function answer(job: ClaudeJob) {
  if (!await send(job.id, { type: 'accepted' })) return;
  // Tells the broker the Mac is still on it, and finds out within seconds if the user stopped the answer.
  const stop = new AbortController();
  const report = async (event: ClaudeJobEvent) => {
    const status = await fetch(`${origin}/api/ai/claude/bridge/${job.id}`, { method: 'POST', headers, body: JSON.stringify(event), signal: AbortSignal.timeout(20_000) }).then((response) => response.status, () => 0);
    if (status === 410) stop.abort();
  };
  const alive = setInterval(() => void report({ type: 'accepted' }), 3_000);
  try {
    const { text, model } = await completeWithClaude({ ...job, onProgress: (progress) => void report({ type: 'progress', text: progress }), signal: stop.signal });
    await send(job.id, { type: 'result', text, model });
  } catch (error) {
    if (stop.signal.aborted) return;
    checkedAt = 0;
    await send(job.id, { type: 'error', error: error instanceof Error ? error.message : 'Claude Code no ha podido responder.' });
  } finally { clearInterval(alive); }
}

console.log('NoteHub Claude bridge started.');
let failures = 0;
for (;;) {
  try {
    const response = await fetch(`${origin}/api/ai/claude/bridge?ready=${checkSignIn() ? 1 : 0}`, { headers, signal: AbortSignal.timeout(35_000) });
    if (response.status === 200) void answer(await response.json() as ClaudeJob);
    else if (response.status !== 204) throw new Error(`The broker answered ${response.status}.`);
    failures = 0;
  } catch (error) {
    if (failures++ === 0) console.error(error instanceof Error ? error.message : error);
    await wait(Math.min(30_000, 2000 * failures));
  }
}
