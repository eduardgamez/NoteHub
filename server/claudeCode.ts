import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

function claudeBin() {
  if (process.env.NOTEHUB_CLAUDE_BIN) return process.env.NOTEHUB_CLAUDE_BIN;
  const onPath = spawnSync('which', ['claude'], { encoding: 'utf8' });
  if (onPath.status === 0 && onPath.stdout.trim()) return onPath.stdout.trim();
  for (const path of [join(homedir(), '.local', 'bin', 'claude'), join(homedir(), '.claude', 'local', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']) {
    if (existsSync(path)) return path;
  }
  return 'claude';
}

// The subscription must pay for these requests: an inherited API key or gateway would
// silently switch Claude Code to API billing, and a parent Claude Code session must not leak in.
export function claudeEnvironment(source: NodeJS.ProcessEnv = process.env) {
  const env = { ...source };
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) delete env[name];
  return env;
}

export function claudeInstalled() {
  return spawnSync(claudeBin(), ['--version'], { timeout: 5000, env: claudeEnvironment() }).status === 0;
}

export function claudeAvailable() {
  // A token from `claude setup-token` is how a server without a browser uses the subscription.
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return claudeInstalled();
  const result = spawnSync(claudeBin(), ['auth', 'status'], { encoding: 'utf8', timeout: 5000, env: claudeEnvironment() });
  try {
    const status = JSON.parse(result.stdout);
    return status.loggedIn === true && status.authMethod === 'claude.ai';
  } catch { return false; }
}

const efforts = ['low', 'medium', 'high'].map((reasoningEffort) => ({ reasoningEffort, description: '' }));
const models = [
  { id: 'sonnet', label: 'Claude Sonnet', default: true, defaultReasoningEffort: 'medium', supportedReasoningEfforts: efforts },
  { id: 'opus', label: 'Claude Opus', default: false, defaultReasoningEffort: 'medium', supportedReasoningEfforts: efforts },
  { id: 'haiku', label: 'Claude Haiku', default: false, defaultReasoningEffort: '', supportedReasoningEfforts: [] },
];
export function listClaudeModels() { return models; }

export function claudeArguments(input: { system: string; model?: string; effort?: string; web?: boolean }) {
  const model = models.find((item) => item.id === input.model) ?? models[0];
  const effort = model.supportedReasoningEfforts.some((item) => item.reasoningEffort === input.effort) ? input.effort : model.defaultReasoningEffort;
  return { model: model.id, args: [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--model', model.id, ...(effort ? ['--effort', effort] : []), '--system-prompt', input.system,
    // NoteHub never lets the model touch files or run commands; web search is the only optional tool.
    '--tools', input.web ? 'WebSearch' : '', ...(input.web ? ['--allowedTools', 'WebSearch'] : []),
    '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--disable-slash-commands',
  ] };
}

export async function completeWithClaude(input: { system: string; prompt: string; images: Array<{ mime: string; data: string }>; model?: string; effort?: string; web?: boolean; onProgress?: (text: string) => void }) {
  const directory = await mkdtemp(join(tmpdir(), 'notehub-claude-'));
  const { model, args } = claudeArguments(input);
  const configuredTimeout = Number(process.env.NOTEHUB_CLAUDE_IDLE_TIMEOUT_MS);
  const idleTimeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 300_000;
  const child = spawn(claudeBin(), args, { cwd: directory, stdio: ['pipe', 'pipe', 'pipe'], env: claudeEnvironment() });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const text = await new Promise<string>((resolve, reject) => {
      let stderr = '';
      let settled = false;
      const finish = (error?: Error, value = '') => { if (settled) return; settled = true; if (error) reject(error); else resolve(value); };
      const resetIdleTimer = () => {
        clearTimeout(timer);
        timer = setTimeout(() => finish(new Error('Claude no ha enviado actividad durante demasiado tiempo. Vuelve a intentarlo.')), idleTimeout);
      };
      resetIdleTimer();
      createInterface({ input: child.stdout }).on('line', (line) => {
        let event: any;
        try { event = JSON.parse(line); } catch { return; }
        resetIdleTimer(); // Thinking and tool activity keep long requests alive.
        if (event.type === 'assistant') {
          for (const part of event.message?.content ?? []) {
            if (part.type === 'tool_use' && part.name === 'WebSearch') input.onProgress?.(typeof part.input?.query === 'string' ? `Buscando en la web: ${part.input.query.slice(0, 200)}` : 'Buscando en la web…');
          }
        }
        if (event.type === 'result') {
          const result = typeof event.result === 'string' ? event.result : '';
          if (event.is_error || event.subtype !== 'success') finish(new Error(result || 'Claude Code could not complete the request.'));
          else if (!result.trim()) finish(new Error('Claude returned an empty response.'));
          else finish(undefined, result);
        }
      });
      child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-600); });
      child.on('error', () => finish(new Error('Claude Code could not be started on this computer.')));
      child.on('exit', (code) => finish(new Error(stderr.trim() || `Claude Code stopped unexpectedly (${code ?? 'unknown'}).`)));
      child.stdin.on('error', () => {});
      child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [
        { type: 'text', text: input.prompt },
        ...input.images.map((image) => ({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data } })),
      ] } })}\n`);
    });
    return { text, model };
  } finally {
    clearTimeout(timer);
    child.kill();
    await rm(directory, { recursive: true, force: true });
  }
}

type LoginState = { status: 'idle' | 'pending' | 'complete' | 'failed'; verificationUrl?: string; userCode?: string; message?: string };
let loginState: LoginState = { status: 'idle' };
let loginProcess: ReturnType<typeof spawn> | undefined;

export function claudeLoginStatus(): LoginState { return loginState; }

// `claude auth login` opens the browser on this computer and finishes by itself once approved.
export function beginClaudeLogin(): LoginState {
  if (loginState.status === 'pending') return loginState;
  const child = spawn(claudeBin(), ['auth', 'login', '--claudeai'], { stdio: ['ignore', 'pipe', 'pipe'], env: claudeEnvironment() });
  loginProcess = child;
  loginState = { status: 'pending' };
  const timeout = setTimeout(() => child.kill(), 10 * 60_000);
  const read = (chunk: Buffer) => {
    const url = String(chunk).match(/https:\/\/\S+/)?.[0];
    if (url && loginProcess === child && loginState.status === 'pending') loginState = { status: 'pending', verificationUrl: url };
  };
  child.stdout?.on('data', read);
  child.stderr?.on('data', read);
  child.on('error', () => { clearTimeout(timeout); if (loginProcess === child) loginState = { status: 'failed', message: 'Could not start Claude sign-in.' }; });
  child.on('exit', (code) => {
    clearTimeout(timeout);
    if (loginProcess !== child) return;
    loginState = code === 0 && claudeAvailable() ? { status: 'complete' } : { status: 'failed', message: 'Claude sign-in did not finish. Run "claude auth login" in a terminal.' };
  });
  return loginState;
}
