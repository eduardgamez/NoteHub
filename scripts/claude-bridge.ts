// Runs on the owner's computer (macOS or Windows). It dials out to the NoteHub broker, waits for requests and answers
// them with the installed Claude Code, which uses its own login. It opens no port and never reads Claude credentials.
//   node claude-bridge.mjs                      answer requests
//   node claude-bridge.mjs pair <origin> <code> connect this computer with the code shown in NoteHub
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ClaudeJob, ClaudeJobEvent } from '../server/claudeBridge';
import { claudeSignedIn, completeWithClaude } from '../server/claudeCode';

const configPath = process.env.NOTEHUB_CLAUDE_BRIDGE_CONFIG ?? join(homedir(), '.config', 'notehub', 'claude-bridge.json');
const secure = (origin: string) => /^https:\/\//.test(origin) || /^http:\/\/127\.0\.0\.1(:|$)/.test(origin);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);

if (process.argv[2] === 'pair') await pair(process.argv[3]?.replace(/\/$/, '') ?? '', process.argv[4] ?? '');
else await serve();

async function pair(origin: string, code: string) {
  if (!secure(origin)) throw new Error('The NoteHub broker must use HTTPS.');
  const token: string = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')).token : randomBytes(32).toString('base64url');
  const response = await fetch(`${origin}/api/ai/claude/bridge/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, tokenSha256: createHash('sha256').update(token).digest('hex') }), signal: AbortSignal.timeout(20_000) });
  if (!response.ok) { console.error('NoteHub did not accept the code. Get a new one in NoteHub and try again.'); process.exitCode = 1; return; }
  mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 });
  writeFileSync(configPath, JSON.stringify({ origin, token }), { mode: 0o600 });
  console.log('Paired.');
}

async function serve() {
  const { origin, token } = JSON.parse(readFileSync(configPath, 'utf8')) as { origin: string; token: string };
  if (!secure(origin)) throw new Error('The NoteHub broker must use HTTPS.');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  // Checked in the background so a slow check never delays the next poll. When Claude Code does not answer,
  // for example while it updates itself, the last known state stays: a real problem shows up in the request.
  let signedIn = await claudeSignedIn() ?? true;
  let checkedAt = Date.now();
  let checking = false;
  const checkSignIn = async () => {
    if (checking || Date.now() - checkedAt < (signedIn ? 300_000 : 15_000)) return;
    checking = true;
    const result = await claudeSignedIn();
    if (result !== null && result !== signedIn) { signedIn = result; log(result ? 'Claude Code is signed in.' : 'Claude Code is signed out.'); }
    checkedAt = Date.now();
    checking = false;
  };

  const post = (id: string, event: ClaudeJobEvent) => fetch(`${origin}/api/ai/claude/bridge/${id}`, { method: 'POST', headers, body: JSON.stringify(event), signal: AbortSignal.timeout(20_000) }).then((response) => response.status, () => 0);
  const send = async (id: string, event: ClaudeJobEvent, attempts: number) => {
    for (let attempt = 1; ; attempt++) {
      const status = await post(id, event);
      if (status && status < 500) return status < 300;
      if (attempt >= attempts) return false;
      await wait(attempt * 1000);
    }
  };

  async function answer(job: ClaudeJob) {
    if (!await send(job.id, { type: 'accepted' }, 1)) return;
    // Tells the broker the computer is still on it, and finds out within seconds if the user stopped the answer.
    const stop = new AbortController();
    const report = async (event: ClaudeJobEvent) => { if (await post(job.id, event) === 410) stop.abort(); };
    const alive = setInterval(() => void report({ type: 'accepted' }), 3_000);
    try {
      const { text, model } = await completeWithClaude({ ...job, onProgress: (progress) => void report({ type: 'progress', text: progress }), signal: stop.signal });
      await send(job.id, { type: 'result', text, model }, 4);
    } catch (error) {
      if (stop.signal.aborted) return;
      checkedAt = 0;
      await send(job.id, { type: 'error', error: error instanceof Error ? error.message : 'Claude Code no ha podido responder.' }, 4);
    } finally { clearInterval(alive); }
  }

  // Timers stop while the computer sleeps, so a jump in the clock means it just woke up: the old connection is dead.
  let current = new AbortController();
  let tick = Date.now();
  setInterval(() => { if (Date.now() - tick > 15_000) current.abort(); tick = Date.now(); }, 3_000);

  log('NoteHub Claude bridge started.');
  let failures = 0;
  for (;;) {
    void checkSignIn();
    current = new AbortController();
    try {
      const response = await fetch(`${origin}/api/ai/claude/bridge?ready=${signedIn ? 1 : 0}`, { headers, signal: AbortSignal.any([current.signal, AbortSignal.timeout(35_000)]) });
      if (response.status === 200) void answer(await response.json() as ClaudeJob).catch((error) => log(String(error)));
      else if (response.status !== 204) throw new Error(`The broker answered ${response.status}.`);
      if (failures) log(`Connected again after ${failures} failed attempts.`);
      failures = 0;
    } catch (error) {
      if (failures++ === 0) log(error instanceof Error ? error.message : String(error));
      await wait(Math.min(5_000, 1000 * failures));
    }
  }
}
