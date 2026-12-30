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
// Only the login kept by Claude Code itself is used; NoteHub never handles its tokens.
export function claudeEnvironment(source: NodeJS.ProcessEnv = process.env) {
  const env = { ...source };
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) delete env[name];
  return env;
}

export function claudeInstalled() {
  return spawnSync(claudeBin(), ['--version'], { timeout: 5000, env: claudeEnvironment() }).status === 0;
}

export function claudeAvailable() {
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

// Claude Code presents its tools as the way to act, so without this Claude calls WebSearch with a
// placeholder query ("noop") instead of asking NoteHub for calendar or file data through the JSON reply.
const runtimeNote = (web?: boolean) => `

Runtime: ${web ? 'WebSearch is your only tool. Use it only when the request needs current public information, always with a real query; never call it as a placeholder.' : 'You have no tools in this step.'} The workspace is not reachable through tools: to read calendar, tasks, files or any other section, reply right away with the JSON that requests it (readWorkspace, readFiles, readBlocks, readInk, gymQueries) and you will receive the data in the next step. Workspace changes, deletions included, are the proposals in that JSON. Your whole reply must be that single JSON object, with no text before or after it.`;

/** Keeps the JSON envelope when Claude adds a sentence or a code fence around it. */
export function jsonEnvelope(raw: string) {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) return raw;
  const candidate = raw.slice(start, end + 1);
  try { return typeof JSON.parse(candidate).text === 'string' ? candidate : raw; } catch { return raw; }
}

export function claudeArguments(input: { system: string; model?: string; effort?: string; web?: boolean }) {
  const model = models.find((item) => item.id === input.model) ?? models[0];
  const effort = model.supportedReasoningEfforts.some((item) => item.reasoningEffort === input.effort) ? input.effort : model.defaultReasoningEffort;
  return { model: model.id, args: [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--model', model.id, ...(effort ? ['--effort', effort] : []), '--system-prompt', input.system + runtimeNote(input.web),
    // NoteHub never lets the model touch files or run commands; web search is the only optional tool.
    '--tools', input.web ? 'WebSearch' : '', ...(input.web ? ['--allowedTools', 'WebSearch'] : []),
    '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--disable-slash-commands',
  ] };
}

export async function completeWithClaude(input: { system: string; prompt: string; images: Array<{ mime: string; data: string }>; model?: string; effort?: string; web?: boolean; onProgress?: (text: string) => void; signal?: AbortSignal }) {
  input.signal?.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), 'notehub-claude-'));
  const { model, args } = claudeArguments(input);
  const configuredTimeout = Number(process.env.NOTEHUB_CLAUDE_IDLE_TIMEOUT_MS);
  const idleTimeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 300_000;
  const child = spawn(claudeBin(), args, { cwd: directory, stdio: ['pipe', 'pipe', 'pipe'], env: claudeEnvironment() });
  let timer: ReturnType<typeof setTimeout> | undefined;
  // iOS drops a request after a minute without data, so a long answer keeps reporting that it is alive.
  let lastProgress = Date.now();
  const progress = (text: string) => { lastProgress = Date.now(); input.onProgress?.(text); };
  let beats = 0;
  const heartbeat = setInterval(() => { if (Date.now() - lastProgress >= 15_000) progress(beats++ % 2 ? 'Claude sigue preparando la respuesta…' : 'Claude está preparando la respuesta…'); }, 5_000);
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
      const stop = () => finish(new Error('Respuesta detenida.'));
      if (input.signal?.aborted) stop(); else input.signal?.addEventListener('abort', stop);
      createInterface({ input: child.stdout }).on('line', (line) => {
        let event: any;
        try { event = JSON.parse(line); } catch { return; }
        resetIdleTimer(); // Thinking and tool activity keep long requests alive.
        if (event.type === 'assistant') {
          for (const part of event.message?.content ?? []) {
            if (part.type !== 'tool_use' || part.name !== 'WebSearch') continue;
            const query = typeof part.input?.query === 'string' ? part.input.query.trim() : '';
            if (query && !/^(?:noop|no-op|none|n\/a|test|placeholder)$/i.test(query)) progress(`Buscando en la web: ${query.slice(0, 200)}`);
          }
        }
        if (event.type === 'result') {
          const result = typeof event.result === 'string' ? event.result : '';
          if (event.is_error || event.subtype !== 'success') finish(new Error(result || 'Claude Code could not complete the request.'));
          else if (!result.trim()) finish(new Error('Claude returned an empty response.'));
          else finish(undefined, jsonEnvelope(result));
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
    clearInterval(heartbeat);
    child.kill();
    await rm(directory, { recursive: true, force: true });
  }
}
