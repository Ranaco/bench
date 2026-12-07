/**
 * Claude's ears, off the page's thread: Whisper (base, English) run in the browser by transformers.js, turning what
 * the microphone caught (16 kHz) into words. On the graphics card (WebGPU) if there is one: its encoder at full
 * precision and its decoder at 4-bit, as transformers.js's own WebGPU Whisper demo runs it; else on the processor,
 * 8-bit. Fetched from Hugging Face the first time and kept by the browser after that.
 */
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { downloads, type Scope } from './downloads';

const MODEL = 'onnx-community/whisper-base.en';

export type HearAsk = { readonly type: 'load' } | { readonly type: 'hear'; readonly id: number; readonly samples: Float32Array };

export type HearTold =
  | { readonly type: 'progress'; readonly fraction: number }
  | { readonly type: 'ready'; readonly device: string; readonly ms: number }
  | { readonly type: 'heard'; readonly id: number; readonly text: string; readonly ms: number }
  | { readonly type: 'failed'; readonly id?: number; readonly error: string };

const scope = self as unknown as Scope<HearAsk, HearTold>;
let model: Promise<AutomaticSpeechRecognitionPipeline> | undefined;

/** transformers.js's `pipeline`, for this one task (its own type, over every task, is too big for TypeScript). */
const speechToText = pipeline as unknown as (task: 'automatic-speech-recognition', model: string, options: Readonly<Record<string, unknown>>) => Promise<AutomaticSpeechRecognitionPipeline>;

function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  model ??= (async () => {
    const begun = performance.now();
    const gpu = 'gpu' in navigator && (await (navigator as Navigator & { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter()) !== null;
    const fetched = downloads((fraction) => {
      scope.postMessage({ type: 'progress', fraction });
    });
    const asr = await speechToText('automatic-speech-recognition', MODEL, {
      device: gpu ? 'webgpu' : 'wasm',
      dtype: gpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
      progress_callback: fetched,
    });
    // Once on a moment of silence: the graphics card's programs are built now, not when you first speak.
    await asr(new Float32Array(16_000));
    scope.postMessage({ type: 'ready', device: gpu ? 'webgpu' : 'wasm', ms: Math.round(performance.now() - begun) });
    return asr;
  })();
  return model;
}

let queue: Promise<void> = Promise.resolve();

scope.onmessage = (event) => {
  const ask = event.data;
  if (ask.type === 'load') {
    load().catch((error: unknown) => {
      model = undefined;
      scope.postMessage({ type: 'failed', error: error instanceof Error ? error.message : String(error) });
    });
    return;
  }
  queue = queue.then(async () => {
    try {
      const asr = await load();
      const begun = performance.now();
      const out = await asr(ask.samples);
      const text = (Array.isArray(out) ? out.map((one) => one.text).join(' ') : out.text).trim();
      scope.postMessage({ type: 'heard', id: ask.id, text, ms: Math.round(performance.now() - begun) });
    } catch (error) {
      scope.postMessage({ type: 'failed', id: ask.id, error: error instanceof Error ? error.message : String(error) });
    }
  });
};
