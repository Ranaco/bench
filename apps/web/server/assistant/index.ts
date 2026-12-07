/**
 * The assistant, on the dev server: you talk to Claude's brain in Bench (src/voice), which hears you in the tab and
 * sends your words here; they're passed to an AI (providers.ts: Claude Code, for now), and its answer comes back as
 * it's written, for the page to say aloud. One conversation per dev server, kept on disk in
 * `.vite/assistant-<port>.json`, so a reload or restart picks up where it was.
 *
 * The page talks to it over the dev server's own socket:
 *   page → server  bench:assistant-hello (it's there: send it the conversation), -warm (you've begun talking: get the
 *                  AI ready), -ask {text}, -cancel, -new
 *   server → page  bench:assistant-state {entries, busy, provider} (all of it), -entry {entry, busy} (one that changed)
 * Answers go to the tab that spoke last (or said hello last), never to every tab: two would both say it aloud.
 *
 * What may talk to it: only a page on this machine. The AI it runs can do anything on this machine (you chose that
 * Claude Code may do everything), so a socket from anywhere else is ignored: Vite already refuses other sites' pages
 * (its socket token and host check); this refuses other machines, if the dev server is ever opened to them (--host).
 *
 * An answer being given when the dev server restarts (which happens in the same Node process when its own code or the
 * Vite config changes, as when Claude edits them) isn't cut off: the assistant giving it carries on until it's done,
 * then a new one, with this code, picks the conversation up (Claude Code resumes it by its id).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { appendFile, mkdir, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { Plugin, ViteDevServer, WebSocketClient } from 'vite';
import { briefFor } from './brief.ts';
import { ClaudeCode, findClaude, freshEnv } from './claudeCode.ts';
import { Conversation, type Entry } from './conversation.ts';
import type { Provider } from './providers.ts';
import { readSettings, SETTINGS_FILE } from './settings.ts';
import type { Heard } from './stream.ts';

/** All of the conversation, as the page is sent it. */
export interface AssistantState {
  readonly entries: readonly Entry[];
  readonly busy: boolean;
  readonly provider: string;
}

type Sink = (event: string, payload: unknown) => void;

/** The longest thing you may say at once. */
const MAX_SAID = 20_000;
const SAVE_MS = 400;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Whether `folder` is `inside` or a folder within it. */
const within = (folder: string, inside: string) => {
  const path = relative(inside, folder);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};

export class Assistant {
  private readonly conversation: Conversation;
  private provider: Provider | undefined;
  private session: string | undefined;
  private sink: Sink | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly port: number,
    private readonly repo: string,
  ) {
    const saved = this.load();
    this.conversation = new Conversation(saved.entries);
    this.session = saved.session;
  }

  private get file(): string {
    return join(this.repo, '.vite', `assistant-${String(this.port)}.json`);
  }

  /** Where what it says goes now (the dev server's socket, to the tab that spoke last). */
  attach(sink: Sink): void {
    this.sink = sink;
  }

  detach(sink: Sink): void {
    if (this.sink === sink) this.sink = undefined;
  }

  state(): AssistantState {
    return { entries: this.conversation.entries, busy: this.conversation.busy, provider: this.provider?.name ?? 'Claude Code' };
  }

  /** Whether an answer's being given. */
  get busy(): boolean {
    return this.conversation.busy;
  }

  /** Lets it go: the conversation's saved now, and its AI let go (the next one picks the conversation up). */
  dispose(): void {
    clearTimeout(this.saveTimer);
    const session = this.provider ? this.provider.session : this.session;
    this.provider?.dispose();
    this.provider = undefined;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, `${JSON.stringify({ session, entries: this.conversation.entries })}\n`);
    } catch {
      // Not saved: the next one starts a new conversation.
    }
  }

  ask(text: string): void {
    const said = text.trim().slice(0, MAX_SAID);
    if (said === '') return;
    this.changed(this.conversation.you(said));
    try {
      this.provider ??= this.makeProvider();
      this.provider.ask(said);
    } catch (error) {
      this.heard({ kind: 'done', outcome: 'failed', error: messageOf(error) });
    }
  }

  /** You've begun talking (or woken it): its AI gets ready, so the answer comes sooner. */
  warm(): void {
    try {
      this.provider ??= this.makeProvider();
      this.provider.warm();
    } catch {
      // Said when you ask: there's no answer to give now.
    }
  }

  cancel(): void {
    this.provider?.cancel();
  }

  /** A new conversation: the AI's let go, and nothing's been said. */
  fresh(): void {
    this.provider?.dispose();
    this.provider = undefined;
    this.session = undefined;
    this.conversation.clear();
    this.save();
    this.sink?.('bench:assistant-state', this.state());
  }

  private readonly heard = (heard: Heard): void => {
    const entry = this.conversation.hear(heard);
    if (entry) this.changed(entry);
    else this.save();
  };

  private changed(entry: Entry): void {
    this.sink?.('bench:assistant-entry', { entry, busy: this.conversation.busy });
    this.save();
  }

  private makeProvider(): Provider {
    const settings = readSettings(this.repo);
    const exe = findClaude(process.env.PATH ?? '', settings.claudeCode.exe);
    if (!exe) {
      throw new Error(
        settings.claudeCode.exe === undefined
          ? `Claude Code isn't on this machine's PATH. Install it, or say where it is (claudeCode.exe in ${SETTINGS_FILE}).`
          : `There's no Claude Code at ${settings.claudeCode.exe} (claudeCode.exe in ${SETTINGS_FILE}).`,
      );
    }
    const cwd = resolve(settings.claudeCode.cwd ?? this.repo);
    const briefFile = join(this.repo, '.vite', `assistant-brief-${String(this.port)}.md`);
    mkdirSync(dirname(briefFile), { recursive: true });
    writeFileSync(briefFile, briefFor({ repo: this.repo, drive: 'shell' }));
    return new ClaudeCode(
      {
        exe,
        cwd,
        addDirs: within(this.repo, cwd) ? [] : [this.repo],
        briefFile,
        // Its Bench commands come to this dev server (tools/bench.mjs reads BENCH_PORT), not to another one open.
        env: freshEnv(process.env, { BENCH_PORT: String(this.port) }),
        ...(settings.claudeCode.model === undefined ? {} : { model: settings.claudeCode.model }),
        ...(settings.claudeCode.effort === undefined ? {} : { effort: settings.claudeCode.effort }),
        ...(this.session === undefined ? {} : { session: this.session }),
      },
      this.heard,
    );
  }

  private load(): { entries: Entry[]; session?: string } {
    try {
      const saved: unknown = JSON.parse(readFileSync(this.file, 'utf8'));
      if (!isObject(saved) || !Array.isArray(saved.entries)) return { entries: [] };
      const entries = saved.entries.filter(
        (entry): entry is Entry => isObject(entry) && typeof entry.id === 'string' && (entry.who === 'you' || entry.who === 'claude') && typeof entry.text === 'string' && Array.isArray(entry.doing),
      );
      return { entries, ...(typeof saved.session === 'string' ? { session: saved.session } : {}) };
    } catch {
      return { entries: [] };
    }
  }

  private save(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const session = this.provider ? this.provider.session : this.session;
      this.session = session;
      const file = this.file;
      void mkdir(dirname(file), { recursive: true })
        .then(() => writeFile(file, `${JSON.stringify({ session, entries: this.conversation.entries })}\n`))
        .catch(() => undefined);
    }, SAVE_MS);
  }
}

/** The assistants, one per dev server's port: kept across the dev server's restarts in this Node process. */
const KEPT = Symbol.for('bench.assistant.kept');
const kept = ((globalThis as Record<symbol, Map<number, unknown> | undefined>)[KEPT] ??= new Map<number, unknown>());

/** One made by this file before a restart: its code may be older than this, and lack what this one has. */
interface Earlier {
  readonly busy?: boolean;
  dispose?(): void;
  detach?(sink: Sink): void;
}

/**
 * The assistant for `port`: the one there is, if it's this code's; one from before a restart only while its answer's
 * still coming (it carries on as it was); else a new one, picking the conversation up from disk.
 */
function assistantFor(port: number, repo: string): Assistant {
  const had = kept.get(port);
  if (had instanceof Assistant) return had;
  const earlier = had as Earlier | undefined;
  // Its answer's still coming: it carries on, in its own code, which does what this one does.
  if (earlier?.busy === true) return earlier as unknown as Assistant;
  earlier?.dispose?.();
  const made = new Assistant(port, repo);
  kept.set(port, made);
  return made;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** The voice's log, kept short: started again once it passes this. */
const LOG_MAX = 512 * 1024;

async function appendLog(file: string, line: string): Promise<void> {
  try {
    await mkdir(dirname(file), { recursive: true });
    const size = await stat(file).then(
      (info) => info.size,
      () => 0,
    );
    if (size > LOG_MAX) await writeFile(file, line);
    else await appendFile(file, line);
  } catch {
    // Not logged: nothing else depends on it.
  }
}

function portOf(dev: ViteDevServer): number | undefined {
  const address = dev.httpServer?.address();
  return typeof address === 'object' && address ? address.port : undefined;
}

export function benchAssistant(): Plugin {
  return {
    name: 'bench-assistant',
    // Only the dev server: never in a build, never in `vite preview`.
    apply: 'serve',
    configureServer(dev) {
      // The tests run on a Vite server too: they need no assistant.
      if (process.env.VITEST) return;
      const repo = resolve(dev.config.root, '../..');

      // Only sockets from this machine.
      const local = new WeakSet<object>();
      dev.ws.on('connection', (socket: object, request: IncomingMessage) => {
        if (LOOPBACK.has(request.socket.remoteAddress ?? '')) local.add(socket);
      });

      let owner: WebSocketClient | undefined;
      const sink: Sink = (event, payload) => {
        try {
          owner?.send(event, payload);
        } catch {
          // Its tab's gone: it says hello again when it's back.
        }
      };
      const assistant = (): Assistant | undefined => {
        const port = portOf(dev);
        if (port === undefined) return undefined;
        const one = assistantFor(port, repo);
        one.attach(sink);
        return one;
      };
      /** Whether a client may talk to it (it's on this machine); if so, answers go to it from now on. */
      const speaking = (client: WebSocketClient): boolean => {
        if (!local.has(client.socket)) return false;
        owner = client;
        return true;
      };

      dev.ws.on('bench:assistant-hello', (_data: unknown, client: WebSocketClient) => {
        if (!speaking(client)) return;
        const one = assistant();
        if (one) client.send('bench:assistant-state', one.state());
      });
      dev.ws.on('bench:assistant-ask', (data: unknown, client: WebSocketClient) => {
        if (!speaking(client) || !isObject(data) || typeof data.text !== 'string') return;
        assistant()?.ask(data.text);
      });
      dev.ws.on('bench:assistant-warm', (_data: unknown, client: WebSocketClient) => {
        if (speaking(client)) assistant()?.warm();
      });
      dev.ws.on('bench:assistant-cancel', (_data: unknown, client: WebSocketClient) => {
        if (local.has(client.socket)) assistant()?.cancel();
      });
      dev.ws.on('bench:assistant-new', (_data: unknown, client: WebSocketClient) => {
        if (speaking(client)) assistant()?.fresh();
      });
      // What the voice in the page did (heard, understood, sent, said), a line each, to `.vite/voice-<port>.log`: there's
      // nothing on screen to show it, so this is where to look when it doesn't answer.
      dev.ws.on('bench:voice-log', (data: unknown, client: WebSocketClient) => {
        const port = portOf(dev);
        if (!local.has(client.socket) || port === undefined || !isObject(data)) return;
        void appendLog(join(repo, '.vite', `voice-${String(port)}.log`), `${new Date().toISOString().slice(11, 23)} ${JSON.stringify(data).slice(0, 2000)}\n`);
      });
      // A restart: this server's socket goes, and the new one's takes over when its page says hello.
      dev.httpServer?.on('close', () => {
        for (const one of kept.values()) (one as Earlier).detach?.(sink);
      });
    },
  };
}
