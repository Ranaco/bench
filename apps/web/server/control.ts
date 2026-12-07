/**
 * Claude's control channel, on the dev server: Claude (tools/bench.mjs) posts command lines here, the Bench tab you're
 * looking at runs them (src/control/host.ts, through the dev server's own socket), and its answer comes back. Only the
 * dev server has it (`vite`, never a build or `vite preview`).
 *
 * What may call it:
 *   - only this machine: the Host must be localhost;
 *   - never a web page: a request that carries an Origin (every browser's cross-site request does) is refused;
 *   - only with the token this server made when it started, written for local tools to read to
 *     `.vite/control-<port>.json` at the top of the repo (which git ignores): another program on this machine without
 *     it is refused too.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import type { Plugin, WebSocketClient } from 'vite';
import { Relay, type Answer, type TabLink, type TabState } from './relay.ts';

const API = '/__claude/';
/** The most a request's body may be: a long script is a few kilobytes. */
const MAX_BODY = 256 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;
const SPEEDS = ['instant', 'fast', 'normal', 'slow'];

function refuse(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: message }));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((done, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        fail(new Error('That script is too long.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      done(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', fail);
  });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export function benchControl(): Plugin {
  return {
    name: 'bench-control',
    // Only the dev server: never in a build, never in `vite preview`.
    apply: 'serve',
    configureServer(dev) {
      // The tests run on a Vite server too: they need no control channel.
      if (process.env.VITEST) return;
      const relay = new Relay();
      const token = randomBytes(24).toString('hex');
      const repo = resolve(dev.config.root, '../..');
      let tokenFile: string | undefined;

      // The token, for local tools: written once the server knows its port, taken away when it stops.
      dev.httpServer?.once('listening', () => {
        const address = dev.httpServer?.address();
        const port = typeof address === 'object' && address ? address.port : dev.config.server.port;
        const dir = join(repo, '.vite');
        tokenFile = join(dir, `control-${String(port)}.json`);
        void mkdir(dir, { recursive: true }).then(() => writeFile(tokenFile ?? '', `${JSON.stringify({ port, token, pid: process.pid })}\n`, { mode: 0o600 }));
      });
      dev.httpServer?.on('close', () => {
        if (tokenFile) void rm(tokenFile, { force: true });
      });

      // The page's side: tabs say hello (and how they are), and answer.
      const links = new WeakMap<object, TabLink>();
      const linkOf = (client: { send(event: string, payload?: unknown): void; socket: object }): TabLink => {
        const had = links.get(client.socket);
        if (had) return had;
        const link: TabLink = {
          send(order) {
            client.send('bench:control-do', order);
          },
        };
        links.set(client.socket, link);
        return link;
      };
      const isTab = (data: unknown): data is TabState & { fresh?: boolean } =>
        isObject(data) && typeof data.tab === 'string' && typeof data.visible === 'boolean' && typeof data.focusedAt === 'number';
      dev.ws.on('bench:control-hello', (data: unknown, client: WebSocketClient) => {
        if (!isTab(data)) return;
        relay.hello({ tab: data.tab, visible: data.visible, focusedAt: data.focusedAt }, linkOf(client), data.fresh === true);
      });
      dev.ws.on('bench:control-done', (data: unknown) => {
        if (isObject(data) && typeof data.id === 'string' && typeof data.ok === 'boolean' && Array.isArray(data.steps)) relay.answered(data as unknown as Answer);
      });
      dev.ws.on('connection', (socket: { on(event: 'close', listener: () => void): void }) => {
        socket.on('close', () => {
          const link = links.get(socket);
          if (link) relay.gone(link);
        });
      });

      const allowed = (req: IncomingMessage): string | undefined => {
        const host = (req.headers.host ?? '').replace(/:\d+$/, '');
        if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return 'Only from this machine.';
        if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) return 'Not from a web page.';
        const given = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer /, ''));
        const wanted = Buffer.from(token);
        if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return 'Wrong or missing token (it’s in .vite/control-<port>.json).';
        return undefined;
      };

      dev.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        if (!url.startsWith(API)) {
          next();
          return;
        }
        const route = new URL(url, 'http://localhost').pathname.slice(API.length);
        const why = allowed(req);
        if (why) {
          refuse(res, 403, why);
          return;
        }
        void (async () => {
          try {
            if (route === 'status' && req.method === 'GET') {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ tabs: relay.tabsNow() }));
              return;
            }
            if (route === 'do' && req.method === 'POST') {
              const body: unknown = JSON.parse(await readBody(req));
              if (!isObject(body) || !Array.isArray(body.lines) || !body.lines.every((line) => typeof line === 'string')) {
                refuse(res, 400, 'Send {"lines": ["add resistor", …]}.');
                return;
              }
              const speed = typeof body.speed === 'string' && SPEEDS.includes(body.speed) ? body.speed : 'normal';
              const timeout = typeof body.timeoutMs === 'number' && body.timeoutMs > 0 ? Math.min(body.timeoutMs, 600_000) : DEFAULT_TIMEOUT_MS;
              const answer = await relay.send(body.lines, speed, timeout);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(answer));
              return;
            }
            refuse(res, 404, 'POST /__claude/do, or GET /__claude/status.');
          } catch (error) {
            refuse(res, 500, error instanceof Error ? error.message : String(error));
          }
        })();
      });
    },
  };
}
