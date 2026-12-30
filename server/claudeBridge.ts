import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

// The owner's Mac dials out to this broker and waits for work, so no port is ever opened on it.
// Claude's credentials stay in Claude Code on the Mac; only prompts and answers travel here.
export interface ClaudeRequest { system: string; prompt: string; images: Array<{ mime: string; data: string }>; model?: string; effort?: string; web?: boolean }
export interface ClaudeJob extends ClaudeRequest { id: string }
export type ClaudeJobEvent = { type: 'accepted' } | { type: 'progress'; text: string } | { type: 'result'; text: string; model: string } | { type: 'error'; error: string };

export class ClaudeMacError extends Error {}
export const macOffline = 'Tu Mac no está disponible: está apagado, en reposo o sin conexión. Enciéndelo para usar Claude, o cambia a Codex.';
export const macSignedOut = 'Tu Mac está encendido, pero Claude Code no tiene la sesión iniciada. Ábrelo en el Mac e inicia sesión.';

interface Pending { timer?: ReturnType<typeof setTimeout>; onProgress?: (text: string) => void; resolve: (value: { text: string; model: string }) => void; reject: (error: Error) => void }

export class ClaudeBridge {
  private readonly tokenHash: Buffer | null;
  private waiting: ((job: ClaudeJob | null) => void) | undefined;
  private queue: ClaudeJob[] = [];
  private pending = new Map<string, Pending>();
  private lastSeen = 0;
  private signedIn = false;

  constructor(tokenSha256: string | undefined, private readonly timing = { poll: 25_000, accept: 8_000, idle: 330_000 }) {
    this.tokenHash = tokenSha256 && /^[a-f0-9]{64}$/i.test(tokenSha256) ? Buffer.from(tokenSha256, 'hex') : null;
  }

  get enabled() { return this.tokenHash !== null; }
  get problem(): string | null {
    // One missed poll means the Mac went to sleep or lost its connection.
    if (Date.now() - this.lastSeen > this.timing.poll + 10_000) return macOffline;
    return this.signedIn ? null : macSignedOut;
  }

  authorized(authorization: string | undefined) {
    const token = authorization?.match(/^Bearer (.+)$/)?.[1];
    return Boolean(this.tokenHash && token && timingSafeEqual(createHash('sha256').update(token).digest(), this.tokenHash));
  }

  /** The Mac asks for its next job; resolves null when there is none, so it can ask again. */
  poll(signedIn: boolean, onAbandon: (abandon: () => void) => void): Promise<ClaudeJob | null> {
    this.lastSeen = Date.now();
    this.signedIn = signedIn;
    this.waiting?.(null);
    const next = this.queue.shift();
    if (next) return Promise.resolve(next);
    return new Promise((resolve) => {
      const finish = (job: ClaudeJob | null) => { clearTimeout(timer); if (this.waiting === finish) this.waiting = undefined; resolve(job); };
      const timer = setTimeout(() => { this.lastSeen = Date.now(); finish(null); }, this.timing.poll);
      this.waiting = finish;
      onAbandon(() => finish(null));
    });
  }

  run(request: ClaudeRequest, onProgress?: (text: string) => void, signal?: AbortSignal): Promise<{ text: string; model: string }> {
    const problem = this.problem;
    if (problem) return Promise.reject(new ClaudeMacError(problem));
    const job: ClaudeJob = { ...request, id: randomUUID() };
    return new Promise((resolve, reject) => {
      this.pending.set(job.id, { onProgress, resolve, reject });
      // A sleeping Mac can leave its connection half open, so the job only counts once acknowledged.
      this.expire(job.id, this.timing.accept, macOffline);
      // The Mac learns that nobody is waiting from the answer to its next event.
      signal?.addEventListener('abort', () => { if (this.pending.has(job.id)) { this.close(job.id); reject(new Error('Respuesta detenida.')); } });
      if (this.waiting) this.waiting(job); else this.queue.push(job);
    });
  }

  /** Returns false when nobody is waiting for that job any more, so the Mac can stop working on it. */
  receive(id: string, event: ClaudeJobEvent): boolean {
    const job = this.pending.get(id);
    if (!job) return false;
    this.lastSeen = Date.now();
    if (event.type === 'result') { this.close(id); job.resolve({ text: event.text, model: event.model }); return true; }
    if (event.type === 'error') { this.close(id); job.reject(new ClaudeMacError(event.error)); return true; }
    this.expire(id, this.timing.idle, 'Se ha perdido la conexión con tu Mac mientras Claude respondía. Vuelve a intentarlo.');
    if (event.type === 'progress') job.onProgress?.(event.text);
    return true;
  }

  private expire(id: string, delay: number, message: string) {
    const job = this.pending.get(id)!;
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      this.close(id);
      if (message === macOffline) this.lastSeen = 0;
      job.reject(new ClaudeMacError(message));
    }, delay);
  }

  private close(id: string) {
    clearTimeout(this.pending.get(id)?.timer);
    this.pending.delete(id);
    this.queue = this.queue.filter((job) => job.id !== id);
  }
}

export function parseJobEvent(body: any): ClaudeJobEvent | null {
  if (body?.type === 'accepted') return { type: 'accepted' };
  if (body?.type === 'progress' && typeof body.text === 'string') return { type: 'progress', text: body.text.slice(0, 1000) };
  if (body?.type === 'result' && typeof body.text === 'string' && typeof body.model === 'string') return { type: 'result', text: body.text, model: body.model };
  if (body?.type === 'error' && typeof body.error === 'string') return { type: 'error', error: body.error.slice(0, 600) };
  return null;
}
