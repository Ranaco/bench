/**
 * What was heard, hands-free, made into a request: its name at the start ("Hey Claude, …") is taken off, and it isn't
 * needed (voice.ts takes what you say to Bench, while its window's the one you're in, as said to Claude). Whisper
 * spells the name as it hears it, so "Hey Cloud" counts too, but only after a greeting. What isn't words (Whisper's
 * "[BLANK_AUDIO]", "(chirping)") and its usual phantom words for noise are never a request.
 */

/** Greetings that call it, and how Whisper may write its name after one. */
const CALLED = /^(?:hey|hi|hello|ok|okay|hay|yo)[\s,.!-]+(?:claude|cloud|clawed|claud|clawd|clod|klaud|klod|clyde|claudia)\b[\s,.!?:;-]*/i;
/** Its name, spelt right, first: "Claude, read the board" (Whisper often writes no comma after it). */
const NAMED = /^claude\b[\s,.!?:;-]*/i;

/** Sounds Whisper writes for what isn't speech: [BLANK_AUDIO], (music), *coughs*. */
const NOT_SPEECH = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g;

/** What Whisper heard, without the sounds it notes that aren't words. */
export function words(transcript: string): string {
  return transcript.replace(NOT_SPEECH, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * What's asked of Claude in something heard hands-free: the words after its name ("" if its name was all that was
 * said), or undefined if it wasn't called.
 */
export function calledFor(transcript: string): string | undefined {
  const said = words(transcript);
  const call = CALLED.exec(said) ?? NAMED.exec(said);
  if (!call) return undefined;
  return said.slice(call[0].length).trim();
}

/** Asking for a new conversation ("new conversation", "start over"): done in Bench, not sent to Claude. */
const FRESH = /^(?:let'?s\s+)?(?:start\s+(?:a\s+)?new\s+conversation|new\s+conversation|start\s+(?:over|again|fresh)|fresh\s+start)[\s.!]*$/i;

/** Whether a request is for a new conversation. */
export const asksFresh = (request: string): boolean => FRESH.test(request.trim());

/** Telling it to stop what it's doing ("stop", "wait", "never mind"): done in Bench, at once. */
const HALT = /^(?:okay[\s,]+|ok[\s,]+)?(?:stop(?:\s+(?:it|that|now))?|wait|hold\s+on|cancel(?:\s+that)?|never\s*mind|be\s+quiet|shut\s+up)[\s.!]*$/i;

export const asksHalt = (request: string): boolean => HALT.test(request.trim());

/** Words that start or fill a thought, said while finding the next ("so", "um", "and the"). */
const FILLERS = new Set(['so', 'um', 'umm', 'uh', 'uhm', 'er', 'erm', 'hmm', 'like', 'well', 'okay', 'ok', 'yeah', 'right', 'now', 'and', 'but', 'or', 'then']);
export const FILLER_WORDS: ReadonlySet<string> = FILLERS;
/** Words a sentence doesn't end on: one that does was cut off mid-thought ("…with a resistor and"). */
const UNFINISHED = new Set([...FILLERS, 'because', 'the', 'a', 'an', 'to', 'with', 'of', 'for', 'in', 'on', 'at', 'from', 'into', 'that', 'which', 'if', 'my', 'your', 'its', 'some', 'is', 'are', 'was', 'be']);

/**
 * Whether something said is only part of a thought: just fillers ("So, um…"), trailing off ("…"), or stopping on a
 * word no sentence ends on ("…to the"). It's kept, and what's said next joins it, as a person waits for you to go on.
 */
export function unfinished(said: string): boolean {
  const plain = said.toLowerCase().trim();
  if (plain === '') return false;
  if (/(\.\.\.|…|-)\s*$/.test(plain)) return true;
  const all = plain.replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter((word) => word !== '');
  const last = all.at(-1);
  if (last === undefined) return false;
  if (all.every((word) => FILLERS.has(word))) return true;
  // Whisper ends a finished sentence with its stop ("…and wire it in?"): only one without is judged by its last word.
  return !/[.?!]["')\]]*$/.test(plain) && UNFINISHED.has(last);
}

/** Whether a request asks for something to be done (answered "Sure." at once), not a question to answer. */
export const asksAction = (said: string): boolean =>
  /\b(build|make|add|draw|put|place|wire|connect|create|open|change|set|move|remove|delete|replace|swap|solder|turn|plug|unplug|fix|try|show|start|run|give|undo|use)\b|\b(can|could|would|will) you\b|\blet'?s\b|\bplease\b/i.test(said);

/** How many words: something said without its name needs two or more to be taken as meant for it. */
export const wordCount = (said: string): number => said.split(/\s+/).filter((word) => /[a-z0-9]/i.test(word)).length;

/** Asking it to stop listening for its name ("stop listening", "go to sleep"): done in Bench. A tap wakes it again. */
const SLEEP = /^(?:please\s+)?(?:stop\s+listening(?:\s+to\s+me)?|go\s+to\s+sleep|sleep)[\s.!]*(?:please[\s.!]*)?$/i;

export const asksSleep = (request: string): boolean => SLEEP.test(request.trim());

/** Whisper's usual words for silence or noise: never a request on their own. */
const PHANTOMS = new Set(['you', 'thank you', 'thanks for watching', 'bye', 'okay', 'so', 'uh', 'um', 'hmm']);

/** Whether something heard is worth sending: real words, not one Whisper makes up from a breath. */
export function worthSending(request: string): boolean {
  const plain = request
    .toLowerCase()
    .replace(/[^a-z0-9' ]/g, '')
    .trim();
  return plain.length >= 2 && !PHANTOMS.has(plain);
}
