/**
 * Reads what Claude Code prints with `--output-format stream-json --include-partial-messages` (one JSON object a line)
 * into what the assistant shows and says: its words as they come, what it's doing (a short phrase for each tool it
 * uses), and when its turn ends. Plain code, tested on lines a real session printed (stream.test.ts).
 *
 * What it printed, and what's taken from it:
 *   - `system` `init`: the session's id (to resume it with, if its process ends). Printed again each turn.
 *   - `stream_event` `content_block_delta` `text_delta`: its words, a few at a time. The same words come again whole
 *     (in `assistant`, and in `result`): only these are used, so nothing's said twice.
 *   - `assistant` with a `tool_use`: a tool it's using, whole (its input complete), for the phrase.
 *   - `result`: the turn's end. After an interrupt it's `error_during_execution`: stopped, not failed.
 *   - Anything from a helper it started (a non-null `parent_tool_use_id`), hooks, notifications, rate limits: ignored.
 */

/** What was heard in one line. */
export type Heard =
  | { readonly kind: 'session'; readonly id: string }
  /** Some of its words. */
  | { readonly kind: 'text'; readonly text: string }
  /** A new paragraph of its words begins (after a tool, say): words on either side aren't run together. */
  | { readonly kind: 'break' }
  /** What it's doing now, in a few words. */
  | { readonly kind: 'doing'; readonly text: string }
  /** Its turn ended: answered, stopped (it was interrupted), or failed (and why). */
  | { readonly kind: 'done'; readonly outcome: 'answered' | 'stopped' | 'failed'; readonly error?: string };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A file's name, from a path either way round. */
const fileName = (path: unknown): string => text(path).split(/[\\/]/).pop() ?? '';

/** Whether a shell command drives Bench (tools/bench.mjs, or `pnpm bench`). */
export const drivesBench = (command: string): boolean => /bench\.mjs|pnpm(\s+--?\S+(\s+\S+)?)*\s+bench\b/.test(command);

/** What a tool use is, in a few words to show (and say), or undefined for one not worth a mention (its to-do list). */
export function doingOf(tool: string, input: unknown): string | undefined {
  const given = isObject(input) ? input : {};
  switch (tool) {
    case 'Bash':
    case 'PowerShell': {
      if (drivesBench(text(given.command))) return 'Working on the board';
      const what = text(given.description).trim();
      return what === '' ? 'Running a command' : what;
    }
    case 'Read':
      return `Reading ${fileName(given.file_path)}`;
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return `Editing ${fileName(given.file_path ?? given.notebook_path)}`;
    case 'Write':
      return `Writing ${fileName(given.file_path)}`;
    case 'Grep':
    case 'Glob':
      return 'Searching the code';
    case 'WebSearch':
      return 'Searching the web';
    case 'WebFetch':
      return 'Reading a web page';
    case 'Task':
    case 'Agent':
      return 'Handing part of it to a helper';
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TaskList':
    case 'TaskGet':
    case 'ToolSearch':
      return undefined;
    default: {
      // A connected service's tool (mcp__<service>__<tool>): named by its service.
      const service = /^mcp__(?<name>.+?)__/.exec(tool)?.groups?.name;
      return `Using ${service === undefined ? tool : service.replaceAll('_', ' ')}`;
    }
  }
}

/**
 * What one line says. `stopping`: an interrupt was asked for this turn, so its end is "stopped", not a failure.
 */
export function hear(line: string, stopping: boolean): Heard[] {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return [];
  }
  if (!isObject(event)) return [];
  // A helper's own work: its words aren't Claude's answer, and what it does is shown as "handing part of it".
  if (typeof event.parent_tool_use_id === 'string') return [];
  switch (event.type) {
    case 'system':
      return event.subtype === 'init' && typeof event.session_id === 'string' ? [{ kind: 'session', id: event.session_id }] : [];
    case 'stream_event': {
      const inner = event.event;
      if (!isObject(inner)) return [];
      if (inner.type === 'content_block_start' && isObject(inner.content_block) && inner.content_block.type === 'text') return [{ kind: 'break' }];
      if (inner.type !== 'content_block_delta' || !isObject(inner.delta) || inner.delta.type !== 'text_delta') return [];
      const words = text(inner.delta.text);
      return words === '' ? [] : [{ kind: 'text', text: words }];
    }
    case 'assistant': {
      const message = event.message;
      if (!isObject(message) || !Array.isArray(message.content)) return [];
      return message.content.flatMap((block): Heard[] => {
        if (!isObject(block) || block.type !== 'tool_use') return [];
        const doing = doingOf(text(block.name), block.input);
        return doing === undefined ? [] : [{ kind: 'doing', text: doing }];
      });
    }
    case 'result': {
      if (event.subtype === 'success' && event.is_error !== true) return [{ kind: 'done', outcome: 'answered' }];
      if (stopping && event.subtype === 'error_during_execution') return [{ kind: 'done', outcome: 'stopped' }];
      const errors = Array.isArray(event.errors) ? event.errors.map(text).filter((one) => one !== '') : [];
      const why = errors.join(' ') || text(event.result) || text(event.subtype) || 'it ended without an answer';
      return [{ kind: 'done', outcome: 'failed', error: why }];
    }
    default:
      return [];
  }
}
