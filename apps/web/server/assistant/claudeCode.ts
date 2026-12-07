/**
 * The assistant as Claude Code: the `claude` command on this machine, run as one long-lived process per conversation
 * that's sent what you say as stream-json, one message a line, and prints what it does the same way (stream.ts).
 *
 * It runs with no permission prompts (`bypassPermissions`): you chose that it may do everything it can in a terminal.
 * It's started without the CLAUDE* variables of whatever started the dev server (a Claude Code session, say), or it
 * would take itself for part of that one.
 *
 * Stopping an answer: an interrupt (a `control_request`), which ends the turn and keeps the process; if it hasn't
 * ended within a few seconds, the process and everything it started are ended. Either way the conversation goes on:
 * a process that's gone is started again with `--resume` and the conversation's id.
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { Listener, Provider } from './providers.ts';
import { hear } from './stream.ts';

export interface ClaudeCodeSetup {
  /** The claude executable. */
  readonly exe: string;
  /** The folder it works in: its memory and settings are that folder's. */
  readonly cwd: string;
  /** Other folders it may work in (the Bench repo, when `cwd` is outside it). */
  readonly addDirs: readonly string[];
  /** What it's told about Bench, appended to its own system prompt (brief.ts, written to a file). */
  readonly briefFile: string;
  readonly env: Readonly<Record<string, string>>;
  readonly model?: string;
  /** How hard it thinks before answering (`--effort`). */
  readonly effort?: string;
  /** A conversation to pick up. */
  readonly session?: string;
}

/** How long a stopped answer may take to end before its process is ended. */
const STOP_MS = 5000;

/** Where `claude` is: on the PATH (as itself, or as the npm package an npm shim runs), or as given. */
export function findClaude(path: string, given?: string): string | undefined {
  if (given !== undefined && given !== '') return existsSync(given) ? given : undefined;
  const windows = process.platform === 'win32';
  for (const dir of path.split(delimiter).filter((one) => one !== '')) {
    const candidates = windows ? [join(dir, 'claude.exe'), join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')] : [join(dir, 'claude')];
    const found = candidates.find((one) => existsSync(one));
    if (found) return found;
  }
  return undefined;
}

/** This environment without the CLAUDE* variables (CLAUDECODE, CLAUDE_CODE_ENTRYPOINT…), plus `extra`. */
export function freshEnv(env: NodeJS.ProcessEnv, extra: Readonly<Record<string, string>>): Record<string, string> {
  const kept = Object.entries(env).filter((entry): entry is [string, string] => !entry[0].toUpperCase().startsWith('CLAUDE') && entry[1] !== undefined);
  return { ...Object.fromEntries(kept), ...extra };
}

/** Ends a process and everything it started (its shells, their commands). */
function endTree(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
    else process.kill(pid, 'SIGTERM');
  } catch {
    // Already gone.
  }
}

/**
 * The processes started, kept across restarts of the dev server (which happen in the same Node process, and load this
 * file again): when Node itself ends, so do they.
 */
const RUNNING = Symbol.for('bench.assistant.claudeProcesses');
const running: Set<number> = ((globalThis as Record<symbol, Set<number> | undefined>)[RUNNING] ??= (() => {
  const pids = new Set<number>();
  process.once('exit', () => {
    for (const pid of pids) endTree(pid);
  });
  return pids;
})());

/** Lines it writes to stderr that are about the user's own hooks, not about it. */
const HOOK_NOISE = /hook/i;

export class ClaudeCode implements Provider {
  readonly name = 'Claude Code';
  private child: ChildProcessWithoutNullStreams | undefined;
  private id: string | undefined;
  private busy = false;
  private stopping = false;
  /** You stopped it: a turn it begins by itself after that (something said before, waiting behind) is stopped too. */
  private dropQueued = false;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  private requests = 0;
  private errors = '';

  constructor(
    private readonly setup: ClaudeCodeSetup,
    private readonly listener: Listener,
  ) {
    this.id = setup.session;
  }

  get session(): string | undefined {
    return this.id;
  }

  warm(): void {
    this.child ??= this.start();
  }

  ask(text: string): void {
    const child = this.child ?? this.start();
    // Asked while a turn's being stopped (you spoke over it): that turn still ends "stopped"; this one comes after.
    if (!this.busy) this.stopping = false;
    this.busy = true;
    this.dropQueued = false;
    child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`);
  }

  cancel(): void {
    // Anything said before this, still waiting its turn behind the answer being stopped, is stopped too.
    this.dropQueued = true;
    this.interrupt();
  }

  /** Interrupts the turn it's on; if that hasn't ended it within a few seconds, its process is ended. */
  private interrupt(): void {
    const child = this.child;
    if (!child || !this.busy || this.stopping) return;
    this.stopping = true;
    this.requests += 1;
    child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: `stop-${String(this.requests)}`, request: { subtype: 'interrupt' } })}\n`);
    this.stopTimer = setTimeout(() => {
      if (this.busy) this.end('stopped');
    }, STOP_MS);
  }

  dispose(): void {
    this.end(undefined);
  }

  /** Ends its process now; a turn it was on ends `outcome`. */
  private end(outcome: 'stopped' | 'failed' | undefined, error?: string): void {
    const child = this.child;
    this.child = undefined;
    clearTimeout(this.stopTimer);
    if (this.busy && outcome) this.listener({ kind: 'done', outcome, ...(error === undefined ? {} : { error }) });
    this.busy = false;
    this.stopping = false;
    if (child?.pid !== undefined) running.delete(child.pid);
    endTree(child?.pid);
  }

  private start(): ChildProcessWithoutNullStreams {
    const { setup } = this;
    const args = [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode',
      'bypassPermissions',
      '--append-system-prompt-file',
      setup.briefFile,
      ...setup.addDirs.flatMap((dir) => ['--add-dir', dir]),
      ...(setup.model ? ['--model', setup.model] : []),
      ...(setup.effort ? ['--effort', setup.effort] : []),
      ...(this.id ? ['--resume', this.id] : []),
    ];
    const resuming = this.id !== undefined;
    let heardSession = false;
    const child = spawn(setup.exe, args, { cwd: setup.cwd, env: setup.env, stdio: 'pipe', windowsHide: true });
    this.child = child;
    this.errors = '';
    if (child.pid !== undefined) running.add(child.pid);
    // Written to after it's gone (it ended between two things said): its exit says so, not an error that would take
    // the dev server down with it.
    child.stdin.on('error', () => undefined);

    let pending = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      pending += chunk;
      let at = pending.indexOf('\n');
      while (at >= 0) {
        const line = pending.slice(0, at);
        pending = pending.slice(at + 1);
        at = pending.indexOf('\n');
        for (const heard of hear(line, this.stopping)) {
          if (heard.kind === 'session') {
            this.id = heard.id;
            heardSession = true;
          }
          if (heard.kind === 'done') {
            this.busy = false;
            this.stopping = false;
            clearTimeout(this.stopTimer);
          } else if (heard.kind !== 'session' && !this.busy) {
            // A turn it began by itself: something said earlier, that waited behind the last answer. If you've
            // stopped it since, this one's stopped as well.
            this.busy = true;
            if (this.dropQueued) this.interrupt();
          }
          this.listener(heard);
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      this.errors = (this.errors + chunk).slice(-4000);
    });
    child.on('error', (error) => {
      if (this.child !== child) return;
      this.end('failed', `Claude Code couldn't start: ${error.message}`);
    });
    child.on('exit', (code) => {
      if (child.pid !== undefined) running.delete(child.pid);
      if (this.child !== child) return;
      this.child = undefined;
      // It couldn't pick the conversation up (gone, or from another folder): the next thing said starts a new one.
      if (resuming && !heardSession) this.id = undefined;
      const why = this.errors
        .split(/\r?\n/)
        .filter((line) => line.trim() !== '' && !HOOK_NOISE.test(line))
        .slice(-3)
        .join(' ');
      if (this.busy) {
        const outcome = this.stopping ? 'stopped' : 'failed';
        this.busy = false;
        this.stopping = false;
        clearTimeout(this.stopTimer);
        const said = resuming && !heardSession ? 'Claude Code couldn’t pick up the conversation, so the next thing you say starts a new one.' : `Claude Code ended (exit code ${String(code)}).`;
        this.listener({ kind: 'done', outcome, ...(outcome === 'failed' ? { error: why === '' ? said : `${said} ${why}` } : {}) });
      }
    });
    return child;
  }
}
