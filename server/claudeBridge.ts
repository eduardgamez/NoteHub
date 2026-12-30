import { createHash, randomInt, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

// The owner's computers dial out to this broker and wait for work, so no port is ever opened on them.
// Claude's credentials stay in Claude Code on each computer; only prompts and answers travel here.
export interface ClaudeRequest { system: string; prompt: string; images: Array<{ mime: string; data: string }>; model?: string; effort?: string; web?: boolean }
export interface ClaudeJob extends ClaudeRequest { id: string }
export type ClaudeJobEvent = { type: 'accepted' } | { type: 'progress'; text: string } | { type: 'result'; text: string; model: string } | { type: 'error'; error: string };

export class ClaudeComputerError extends Error {}
export const computerOffline = 'Tu ordenador no está disponible: está apagado, en reposo o sin conexión. Enciéndelo para usar Claude, o cambia a Codex.';
export const computerSignedOut = 'Tu ordenador está encendido, pero Claude Code no tiene la sesión iniciada. Ábrelo allí e inicia sesión.';

interface Computer { waiting?: (job: ClaudeJob | null) => void; lastSeen: number; signedIn: boolean }
interface Pending { job: ClaudeJob; tried: Set<string>; computer?: string; timer?: ReturnType<typeof setTimeout>; onProgress?: (text: string) => void; resolve: (value: { text: string; model: string }) => void; reject: (error: Error) => void }

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const isHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const pairingLifetime = 10 * 60_000;

export class ClaudeBridge {
  private computers = new Map<string, Computer>();
  private pending = new Map<string, Pending>();
  private pairing: { code: string; expires: number; attempts: number } | undefined;

  /** tokenHashes come from the server configuration; storePath keeps the computers paired from the app. */
  constructor(tokenHashes = '', private readonly storePath?: string, private readonly timing = { poll: 25_000, accept: 8_000, idle: 330_000 }) {
    for (const hash of [...tokenHashes.toLowerCase().split(','), ...this.stored()].map((item) => item.trim()).filter(isHash)) this.add(hash);
  }

  get enabled() { return this.computers.size > 0; }
  get canPair() { return this.storePath !== undefined; }
  get problem(): string | null {
    const online = [...this.computers.keys()].filter((id) => this.online(id));
    if (!online.length) return computerOffline;
    return online.some((id) => this.computers.get(id)!.signedIn) ? null : computerSignedOut;
  }

  /** Which paired computer is calling, looked up by the hash of its token. */
  identify(authorization: string | undefined): string | null {
    const token = authorization?.match(/^Bearer (.+)$/)?.[1];
    const id = token ? sha256(token) : '';
    return this.computers.has(id) ? id : null;
  }

  startPairing() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Without characters that look alike.
    const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
    this.pairing = { code, expires: Date.now() + pairingLifetime, attempts: 0 };
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, minutes: pairingLifetime / 60_000 };
  }

  /** The computer sends the code shown in the app and only the hash of the token it keeps. */
  pair(code: unknown, tokenHash: unknown): boolean {
    const pairing = this.pairing;
    if (!pairing || !this.storePath || typeof code !== 'string' || !isHash(tokenHash)) return false;
    if (Date.now() > pairing.expires || ++pairing.attempts > 10) { this.pairing = undefined; return false; }
    if (code.toUpperCase().replace(/[^A-Z0-9]/g, '') !== pairing.code) return false;
    const stored = [...new Set([...this.stored(), tokenHash])];
    writeFileSync(`${this.storePath}.new`, JSON.stringify(stored), { mode: 0o600 });
    renameSync(`${this.storePath}.new`, this.storePath);
    this.pairing = undefined;
    this.add(tokenHash);
    return true;
  }

  /** A computer asks for its next job; resolves null when there is none, so it can ask again. */
  poll(id: string, signedIn: boolean, onAbandon: (abandon: () => void) => void): Promise<ClaudeJob | null> {
    const computer = this.computers.get(id)!;
    computer.lastSeen = Date.now();
    computer.signedIn = signedIn;
    computer.waiting?.(null);
    return new Promise((resolve) => {
      const finish = (job: ClaudeJob | null) => { clearTimeout(timer); if (computer.waiting === finish) computer.waiting = undefined; resolve(job); };
      const timer = setTimeout(() => { computer.lastSeen = Date.now(); finish(null); }, this.timing.poll);
      computer.waiting = finish;
      onAbandon(() => finish(null));
      if (signedIn) for (const job of this.pending.values()) if (!job.computer && !job.tried.has(id)) { this.assign(job, id); break; }
    });
  }

  run(request: ClaudeRequest, onProgress?: (text: string) => void, signal?: AbortSignal): Promise<{ text: string; model: string }> {
    const problem = this.problem;
    if (problem) return Promise.reject(new ClaudeComputerError(problem));
    const job: ClaudeJob = { ...request, id: randomUUID() };
    return new Promise((resolve, reject) => {
      const pending: Pending = { job, tried: new Set(), onProgress, resolve, reject };
      this.pending.set(job.id, pending);
      this.dispatch(pending);
      // The computer learns that nobody is waiting from the answer to its next event.
      signal?.addEventListener('abort', () => { if (this.pending.has(job.id)) { this.close(job.id); reject(new Error('Respuesta detenida.')); } });
    });
  }

  /** Returns false when nobody is waiting for that job any more, so the computer can stop working on it. */
  receive(computerId: string, id: string, event: ClaudeJobEvent): boolean {
    this.computers.get(computerId)!.lastSeen = Date.now();
    const pending = this.pending.get(id);
    if (!pending || pending.computer !== computerId) return false;
    if (event.type === 'result') { this.close(id); pending.resolve({ text: event.text, model: event.model }); return true; }
    if (event.type === 'error') { this.close(id); pending.reject(new ClaudeComputerError(event.error)); return true; }
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      this.close(id);
      pending.reject(new ClaudeComputerError('Se ha perdido la conexión con tu ordenador mientras Claude respondía. Vuelve a intentarlo.'));
    }, this.timing.idle);
    if (event.type === 'progress') pending.onProgress?.(event.text);
    return true;
  }

  // One missed poll means the computer went to sleep or lost its connection.
  private online(id: string) { return Date.now() - this.computers.get(id)!.lastSeen <= this.timing.poll + 10_000; }

  /** Gives the job to a waiting computer, or leaves it for the next one that asks. */
  private dispatch(pending: Pending) {
    const usable = [...this.computers].filter(([id, computer]) => computer.signedIn && this.online(id) && !pending.tried.has(id));
    if (!usable.length) { this.close(pending.job.id); pending.reject(new ClaudeComputerError(computerOffline)); return; }
    const ready = usable.filter(([, computer]) => computer.waiting).sort((a, b) => b[1].lastSeen - a[1].lastSeen)[0];
    if (ready) { this.assign(pending, ready[0]); return; }
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => { for (const [id] of usable) this.missed(pending, id); this.dispatch(pending); }, this.timing.accept);
  }

  private assign(pending: Pending, id: string) {
    pending.computer = id;
    clearTimeout(pending.timer);
    // A sleeping computer can leave its connection half open, so the job only counts once acknowledged.
    pending.timer = setTimeout(() => { pending.computer = undefined; this.missed(pending, id); this.dispatch(pending); }, this.timing.accept);
    this.computers.get(id)!.waiting!(pending.job);
  }

  private missed(pending: Pending, id: string) { pending.tried.add(id); this.computers.get(id)!.lastSeen = 0; }
  private add(id: string) { if (!this.computers.has(id)) this.computers.set(id, { lastSeen: 0, signedIn: false }); }
  private close(id: string) { clearTimeout(this.pending.get(id)?.timer); this.pending.delete(id); }
  private stored(): string[] {
    if (!this.storePath) return [];
    try { const value = JSON.parse(readFileSync(this.storePath, 'utf8')); return Array.isArray(value) ? value.filter(isHash) : []; } catch { return []; }
  }
}

export function parseJobEvent(body: any): ClaudeJobEvent | null {
  if (body?.type === 'accepted') return { type: 'accepted' };
  if (body?.type === 'progress' && typeof body.text === 'string') return { type: 'progress', text: body.text.slice(0, 1000) };
  if (body?.type === 'result' && typeof body.text === 'string' && typeof body.model === 'string') return { type: 'result', text: body.text, model: body.model };
  if (body?.type === 'error' && typeof body.error === 'string') return { type: 'error', error: body.error.slice(0, 600) };
  return null;
}
