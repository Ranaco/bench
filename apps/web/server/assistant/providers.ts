/**
 * An AI the assistant talks to: Claude Code (claudeCode.ts), and later the Anthropic API or any OpenAI-compatible one.
 * Each is told what you said, and tells back what it heard from its AI in the same few kinds (stream.ts's `Heard`):
 * its words as they come, what it's doing, and the end of its turn. Every one drives Bench the same way.
 */
import type { Heard } from './stream.ts';

/** Where a provider tells what it heard. */
export type Listener = (heard: Heard) => void;

export interface Provider {
  /** Its name. */
  readonly name: string;
  /** The conversation's id with its AI, if it keeps one (to pick it up again after a restart). */
  readonly session: string | undefined;
  /** Gets ready to be asked (Claude Code's process starts): you've begun talking, and the answer comes sooner. */
  warm(): void;
  /** Something you said. What it does in answer comes to its listener. */
  ask(text: string): void;
  /** Stops the answer it's giving, if it's giving one: its turn ends, "stopped". */
  cancel(): void;
  /** Lets it go (ends its process, if it has one). */
  dispose(): void;
}
