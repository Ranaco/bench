import { describe, expect, it } from 'vitest';
import { doingOf, drivesBench, hear, type Heard } from './stream';

// Lines in the shapes Claude Code 2.1 printed in a real session (trimmed to what's read).
const INIT = '{"type":"system","subtype":"init","cwd":"C:\\\\code","session_id":"60d59331-124f-4f2f-ac4f-deffed2c8005","model":"claude-opus-5-5","permissionMode":"bypassPermissions"}';
const HOOK = '{"type":"system","subtype":"hook_response","hook_name":"SessionStart:startup","output":"notes","session_id":"60d59331"}';
const THINKING = '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":""}},"parent_tool_use_id":null,"session_id":"60d59331"}';
const TEXT_START = '{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}},"parent_tool_use_id":null}';
const DELTA = (words: string) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } }, parent_tool_use_id: null });
const WHOLE = '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Three."}]},"parent_tool_use_id":null}';
const TOOL = (name: string, input: object) =>
  JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_01', name, input, caller: { type: 'direct' } }] }, parent_tool_use_id: null });
const SUCCESS = '{"type":"result","subtype":"success","is_error":false,"result":"Three.","stop_reason":"end_turn","session_id":"60d59331"}';
const INTERRUPTED = '{"type":"result","subtype":"error_during_execution","is_error":true,"stop_reason":"tool_use","session_id":"60d59331"}';
const NOTICE = '{"type":"system","subtype":"notification","key":"stop-hook-error","text":"Stop hook error occurred"}';
const LIMITS = '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}}';

const all = (lines: readonly string[], stopping = false): Heard[] => lines.flatMap((line) => hear(line, stopping));

describe('reading Claude Code’s stream-json', () => {
  it('takes the session id, and its words from the deltas only (not again whole, nor from the result)', () => {
    expect(all([HOOK, INIT, THINKING, TEXT_START, DELTA('Thr'), DELTA('ee.'), WHOLE, NOTICE, LIMITS, SUCCESS])).toEqual([
      { kind: 'session', id: '60d59331-124f-4f2f-ac4f-deffed2c8005' },
      { kind: 'break' },
      { kind: 'text', text: 'Thr' },
      { kind: 'text', text: 'ee.' },
      { kind: 'done', outcome: 'answered' },
    ]);
  });

  it('says what a tool is doing, from the whole tool use', () => {
    expect(all([TOOL('Bash', { command: 'ping -n 25 127.0.0.1', description: 'Ping localhost 25 times' })])).toEqual([{ kind: 'doing', text: 'Ping localhost 25 times' }]);
    expect(all([TOOL('Edit', { file_path: 'C:\\code\\bench\\apps\\web\\src\\App.tsx' })])).toEqual([{ kind: 'doing', text: 'Editing App.tsx' }]);
  });

  it('calls an interrupted turn stopped, and any other unsuccessful end failed', () => {
    expect(all([INTERRUPTED], true)).toEqual([{ kind: 'done', outcome: 'stopped' }]);
    expect(all([INTERRUPTED], false)).toEqual([{ kind: 'done', outcome: 'failed', error: 'error_during_execution' }]);
    const tooLong = '{"type":"result","subtype":"success","is_error":true,"result":"Prompt is too long"}';
    expect(all([tooLong])).toEqual([{ kind: 'done', outcome: 'failed', error: 'Prompt is too long' }]);
  });

  it('leaves out a helper’s own words and tools', () => {
    const helper = JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'from a helper' } }, parent_tool_use_id: 'toolu_09' });
    expect(all([helper, '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{}}]},"parent_tool_use_id":"toolu_09"}'])).toEqual([]);
  });

  it('ignores lines that aren’t JSON', () => {
    expect(all(['', 'Warning: something', '[1,2]'])).toEqual([]);
  });
});

describe('what a tool use is called', () => {
  it('calls driving Bench working on the board', () => {
    expect(drivesBench('node "C:/code/bench/tools/bench.mjs" "add led into BB1 c12"')).toBe(true);
    expect(drivesBench('pnpm bench read')).toBe(true);
    expect(drivesBench('pnpm --dir C:/code/bench bench read')).toBe(true);
    expect(drivesBench('pnpm build')).toBe(false);
    expect(doingOf('Bash', { command: 'pnpm bench "add resistor ohms=330"', description: 'Add a resistor' })).toBe('Working on the board');
  });

  it('names a connected service by its name, and leaves its to-do list out', () => {
    expect(doingOf('mcp__claude_ai_Gmail__search', {})).toBe('Using claude ai Gmail');
    expect(doingOf('TodoWrite', {})).toBeUndefined();
    expect(doingOf('Bash', {})).toBe('Running a command');
  });
});
