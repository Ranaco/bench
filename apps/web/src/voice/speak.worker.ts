/**
 * Claude's voice, off the page's thread: Kokoro (82M, text to speech) run in the browser by kokoro-js. On the
 * graphics card (WebGPU) at full precision, as kokoro-js recommends for it; else on the processor, 8-bit. The model's
 * fetched from Hugging Face the first time and kept by the browser after that.
 */
import { KokoroTTS } from 'kokoro-js';
import { downloads, type Scope } from './downloads';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';

/** What the page asks. */
export type SpeakAsk =
  | { readonly type: 'load' }
  | { readonly type: 'say'; readonly id: number; readonly text: string; readonly voice: string; readonly speed: number }
  /** Stopped: sentences up to this one that aren't made yet aren't made (a new answer isn't kept waiting behind them). */
  | { readonly type: 'cut'; readonly upTo: number };

/** What it's told back. */
export type SpeakTold =
  | { readonly type: 'progress'; readonly fraction: number }
  | { readonly type: 'ready'; readonly device: string; readonly ms: number }
  | { readonly type: 'audio'; readonly id: number; readonly samples: Float32Array; readonly rate: number; readonly ms: number }
  | { readonly type: 'failed'; readonly id?: number; readonly error: string };

const scope = self as unknown as Scope<SpeakAsk, SpeakTold>;
let model: Promise<KokoroTTS> | undefined;

function load(): Promise<KokoroTTS> {
  model ??= (async () => {
    const begun = performance.now();
    const gpu = 'gpu' in navigator && (await (navigator as Navigator & { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter()) !== null;
    const fetched = downloads((fraction) => {
      scope.postMessage({ type: 'progress', fraction });
    });
    const tts = await KokoroTTS.from_pretrained(MODEL, { dtype: gpu ? 'fp32' : 'q8', device: gpu ? 'webgpu' : 'wasm', progress_callback: fetched });
    // Once, unheard: the graphics card's programs are built now (the first sentence takes several times longer
    // than the rest), not when it first has something to say.
    await tts.generate('Ready.', { voice: 'bm_george' });
    scope.postMessage({ type: 'ready', device: gpu ? 'webgpu' : 'wasm', ms: Math.round(performance.now() - begun) });
    return tts;
  })();
  return model;
}

/** Every voice it has, by name (kokoro-js types them as its own keys). */
type Voice = Parameters<KokoroTTS['generate']>[1] extends { voice?: infer V } | undefined ? V : never;

// One at a time, in order: each sentence's audio comes back before the next is made.
let queue: Promise<void> = Promise.resolve();
let cutUpTo = 0;

scope.onmessage = (event) => {
  const ask = event.data;
  if (ask.type === 'cut') {
    cutUpTo = Math.max(cutUpTo, ask.upTo);
    return;
  }
  if (ask.type === 'load') {
    load().catch((error: unknown) => {
      model = undefined;
      scope.postMessage({ type: 'failed', error: error instanceof Error ? error.message : String(error) });
    });
    return;
  }
  queue = queue.then(async () => {
    if (ask.id <= cutUpTo) return;
    try {
      const tts = await load();
      const begun = performance.now();
      const audio = await tts.generate(ask.text, { voice: ask.voice as Voice, speed: ask.speed });
      const samples = audio.audio;
      scope.postMessage({ type: 'audio', id: ask.id, samples, rate: audio.sampling_rate, ms: Math.round(performance.now() - begun) }, [samples.buffer]);
    } catch (error) {
      scope.postMessage({ type: 'failed', id: ask.id, error: error instanceof Error ? error.message : String(error) });
    }
  });
};
