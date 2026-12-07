#!/usr/bin/env node
/**
 * Drives Bench from the command line: sends command lines to the Bench tab open in your browser, through the dev
 * server (apps/web/server/control.ts), and prints what each did. No dependencies: plain Node.
 *
 *   pnpm bench "new Night light" "board breadboard at 0,0 size 84x54.6" "add led into BB1 c12"
 *   pnpm bench -f script.txt          one command a line (# starts a comment)
 *   echo "read" | pnpm bench          from stdin
 *   pnpm bench --status               the Bench tabs the dev server knows of
 *
 * Options: --speed instant|fast|normal|slow (normal), --port 5180, --timeout 120 (seconds), --json.
 * Without --port: the BENCH_PORT environment variable's (the assistant's Claude Code is given the port of the dev
 * server that started it), else 5180's, else the newest server's.
 * Exit codes: 0 done, 1 a command was refused (the rest weren't run), 2 no dev server, no token or no Bench tab.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = join(repo, '.vite');

function fail(message, code = 2) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function options(argv) {
  const fromEnv = Number(process.env.BENCH_PORT);
  const out = { speed: 'normal', port: Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : undefined, timeout: 120, json: false, file: undefined, status: false, lines: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--speed') out.speed = argv[++i];
    else if (arg === '--port') out.port = Number(argv[++i]);
    else if (arg === '--timeout') out.timeout = Number(argv[++i]);
    else if (arg === '--json') out.json = true;
    else if (arg === '--status') out.status = true;
    else if (arg === '-f' || arg === '--file') out.file = argv[++i];
    else if (arg === '--') continue;
    else out.lines.push(...arg.split(/\r?\n/));
  }
  return out;
}

/** The dev server's port and token: the one asked for, else 5180's, else the newest. */
function server(port) {
  if (!existsSync(tokens)) fail('No Bench dev server: start it (pnpm dev) and open Bench in a browser.');
  const files = readdirSync(tokens).filter((name) => /^control-\d+\.json$/.test(name));
  const wanted = port !== undefined ? `control-${String(port)}.json` : files.includes('control-5180.json') ? 'control-5180.json' : files.sort((a, b) => statSync(join(tokens, b)).mtimeMs - statSync(join(tokens, a)).mtimeMs)[0];
  if (!wanted || !files.includes(wanted)) fail(`No Bench dev server${port === undefined ? '' : ` on port ${String(port)}`}: start it (pnpm dev) and open Bench in a browser.`);
  return JSON.parse(readFileSync(join(tokens, wanted), 'utf8'));
}

function call(port, token, method, path, body) {
  return new Promise((done, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      { host: 'localhost', port, method, path, headers: { Authorization: `Bearer ${token}`, ...(text === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) }) } },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            done({ status: res.statusCode ?? 0, body: JSON.parse(data) });
          } catch {
            done({ status: res.statusCode ?? 0, body: { error: data } });
          }
        });
      },
    );
    req.on('error', reject);
    if (text !== undefined) req.write(text);
    req.end();
  });
}

async function stdinLines() {
  if (process.stdin.isTTY) return [];
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text.split(/\r?\n/);
}

const opts = options(process.argv.slice(2));
const { port, token } = server(opts.port);

if (opts.status) {
  const answer = await call(port, token, 'GET', '/__claude/status').catch((error) => fail(`The dev server on port ${String(port)} didn't answer: ${error.message}`));
  process.stdout.write(`${JSON.stringify(answer.body, null, 2)}\n`);
  process.exit(answer.status === 200 ? 0 : 2);
}

let lines = opts.lines;
if (opts.file) lines = [...lines, ...readFileSync(opts.file, 'utf8').split(/\r?\n/)];
if (lines.length === 0) lines = await stdinLines();
if (lines.every((line) => line.trim() === '' || line.trim().startsWith('#'))) fail('No commands. Try: pnpm bench help');

const answer = await call(port, token, 'POST', '/__claude/do', { lines, speed: opts.speed, timeoutMs: opts.timeout * 1000 }).catch((error) =>
  fail(`The dev server on port ${String(port)} didn't answer: ${error.message}`),
);
if (answer.status !== 200) fail(`Refused: ${answer.body.error ?? answer.status}`);
const result = answer.body;
if (opts.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
else {
  for (const step of result.steps) {
    const mark = step.ok ? '✓' : '✗';
    const said = step.says.includes('\n') ? `\n${step.says.replace(/^/gm, '  ')}` : ` ${step.says}`;
    process.stdout.write(step.line ? `${mark} ${step.line} →${said}\n` : `${mark}${said}\n`);
  }
}
const noTab = !result.ok && result.steps.length === 1 && result.steps[0].line === '' && /No Bench tab|didn't answer|reloaded|closed/.test(result.steps[0].says);
process.exit(result.ok ? 0 : noTab ? 2 : 1);
