/**
 * The assistant's settings, in `bench.assistant.local.json` at the top of the repo: this machine's, so git ignores it
 * (keys for the API providers will live there too, and never go to the page).
 *
 *   {
 *     "claudeCode": {
 *       "cwd": "C:/Users/you/Code",   the folder Claude Code works in, whose memory and settings it has (the repo, if not given)
 *       "model": "claude-opus-5-5",   its model (its own default, if not given)
 *       "exe": "C:/…/claude.exe",     where it is (found on the PATH, if not given)
 *       "effort": "low"               how hard it thinks before answering (low, the default, answers soonest)
 *     }
 *   }
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SETTINGS_FILE = 'bench.assistant.local.json';

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

export interface ClaudeCodeSettings {
  readonly cwd?: string;
  readonly model?: string;
  readonly exe?: string;
  /** How hard it thinks before it answers: low by default, as talking wants quick answers (`--effort`). */
  readonly effort?: Effort;
}

export interface AssistantSettings {
  readonly claudeCode: ClaudeCodeSettings;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const word = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);

/** The settings (none set, if there's no file or it can't be read). */
export function readSettings(repo: string): AssistantSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(repo, SETTINGS_FILE), 'utf8'));
  } catch {
    raw = {};
  }
  const claude = isObject(raw) && isObject(raw.claudeCode) ? raw.claudeCode : {};
  const cwd = word(claude.cwd);
  const model = word(claude.model);
  const exe = word(claude.exe);
  const effort = EFFORTS.find((one) => one === word(claude.effort)) ?? 'low';
  return {
    claudeCode: {
      ...(cwd === undefined ? {} : { cwd }),
      ...(model === undefined ? {} : { model }),
      ...(exe === undefined ? {} : { exe }),
      effort,
    },
  };
}
