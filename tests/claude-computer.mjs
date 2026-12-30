// Connects this computer to a local broker with an invented Claude Code and an invented account, and checks that
// Claude stays available after a restart of the broker, a crash of the bridge and a new installation.
// On Windows it goes through the real installer and expects the invented claude.exe in %USERPROFILE%\.local\bin.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const windows = process.platform === 'win32';
const folder = mkdtempSync(join(tmpdir(), 'notehub-computer-'));
const published = join(folder, 'web');
const [brokerPort, accountPort, webPort] = [8921, 8922, 8923];
const origin = `http://127.0.0.1:${brokerPort}`;
const web = `http://127.0.0.1:${webPort}`;
const started = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (label, check, seconds = 40) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(300)) if (await check().catch(() => false)) return;
  throw new Error(`Timed out: ${label}`);
};

execFileSync(process.execPath, ['scripts/build-windows.mjs', published, web, origin], { stdio: 'inherit' });
const account = createServer((request, response) => {
  const owner = request.headers.authorization === 'Bearer owner';
  response.writeHead(owner ? 200 : 401, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(owner ? { id: '1', aud: 'authenticated', email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' } : { message: 'no' }));
}).listen(accountPort, '127.0.0.1');
const files = createServer((request, response) => {
  try { response.end(readFileSync(join(published, request.url.slice(1).replace(/[^\w.-]/g, '')))); } catch { response.writeHead(404).end(); }
}).listen(webPort, '127.0.0.1');

const env = { ...process.env, NOTEHUB_CLAUDE_BRIDGE_CONFIG: join(folder, 'bridge.json') };
if (!windows) {
  env.NOTEHUB_CLAUDE_BIN = join(folder, 'claude');
  writeFileSync(env.NOTEHUB_CLAUDE_BIN, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === 'auth') console.log('{"loggedIn":true,"authMethod":"claude.ai"}');
else { const size = require('fs').statSync(args[args.indexOf('--system-prompt-file') + 1]).size; process.stdin.resume().on('end', () => console.log(JSON.stringify({ type: 'result', subtype: 'success', result: JSON.stringify({ text: 'system ' + size }) }))); }
`);
  chmodSync(env.NOTEHUB_CLAUDE_BIN, 0o700);
}
const startBroker = async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { stdio: 'inherit', env: { ...process.env, PORT: String(brokerPort), NOTEHUB_REQUIRE_AUTH: 'true', SUPABASE_URL: `http://127.0.0.1:${accountPort}`, SUPABASE_PUBLISHABLE_KEY: 'test', NOTEHUB_CODEX_REMOTE_EMAILS: 'owner@example.com', NOTEHUB_CLAUDE_COMPUTERS: join(folder, 'computers.json'), NOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256: '' } });
  started.push(child);
  await until('broker', async () => (await fetch(`${origin}/api/health`)).ok);
  return child;
};
const call = (path, options = {}, user = 'owner') => fetch(`${origin}${path}`, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user}` } });
const available = async () => { const status = await (await call('/api/ai/status?claude=1')).json(); return status.providers.claude === true; };
const ask = async () => {
  const response = await call('/api/ai/complete', { method: 'POST', body: JSON.stringify({ provider: 'claude', messages: [{ role: 'user', content: 'Hola, ¿qué tal? 😀' }], context: [], permissions: {} }) });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.match(body.text, /^system \d{4,}$/);
};
const powershell = (command) => execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8', env: { ...process.env, PSModulePath: '' } }).trim();
const bridges = () => powershell("(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*claude-bridge.mjs*' }).ProcessId").split(/\s+/).filter(Boolean);
let bridge;
const connect = async () => {
  const { code } = await (await call('/api/ai/claude/pair', { method: 'POST' })).json();
  if (windows) {
    // The window waits for a key at the end, so the input is closed. Nothing may keep this command open.
    const installer = spawn('cmd.exe', ['/d', '/c', join(published, 'conectar-claude.cmd')], { stdio: ['pipe', 'inherit', 'inherit'], timeout: 300_000, env: { ...process.env, NOTEHUB_PAIR_CODE: code } });
    installer.stdin.end('\r\n');
    await new Promise((resolve) => installer.on('exit', resolve));
  } else {
    const program = join(published, 'claude-bridge.mjs');
    execFileSync(process.execPath, [program, 'pair', origin, code], { env, stdio: 'inherit' });
    bridge?.kill();
    bridge = spawn(process.execPath, [program], { env, stdio: 'inherit' });
    started.push(bridge);
  }
  assert.ok(existsSync(join(folder, 'computers.json')), 'This computer was not paired.');
};

try {
  let broker = await startBroker();
  assert.equal((await call('/api/ai/claude/pair', { method: 'POST' }, 'stranger')).status, 401);
  assert.equal((await fetch(`${origin}/api/ai/claude/bridge/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'AAAA-AAAA', tokenSha256: 'a'.repeat(64) }) })).status, 403);
  await connect();
  await until('Claude after connecting', available);
  await ask();

  broker.kill();
  await wait(4000);
  broker = await startBroker();
  await until('Claude after a broker restart', available, 15);
  await ask();

  if (windows) {
    const startup = powershell("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').NoteHubClaude");
    assert.match(startup, /^conhost\.exe --headless .*claude-bridge\.cmd/);
    const [before] = bridges();
    powershell(`Stop-Process -Force -Id ${before}`);
    await until('bridge after a crash', async () => { const [now] = bridges(); return now && now !== before; });
    await wait(3000);
    await ask();
    await connect();
    await until('bridge after installing again', async () => bridges().length === 1);
    await wait(3000);
    await ask();
    // What Windows runs at sign-in, started from nothing.
    powershell("Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.Name -ne 'powershell.exe' -and $_.CommandLine -like '*NoteHub\\claude-bridge.*' } | ForEach-Object { Stop-Process -Force -Id $_.ProcessId -ErrorAction SilentlyContinue }");
    assert.equal(bridges().length, 0);
    powershell(`Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${startup}' } | Out-Null`);
    await until('bridge from the startup command', async () => bridges().length === 1);
    await wait(3000);
    await ask();
  }
  console.log('Claude computer checks passed.');
} finally { for (const child of started) child.kill(); account.close(); files.close(); }
process.exit();
