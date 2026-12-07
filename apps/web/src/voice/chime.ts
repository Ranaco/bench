/**
 * Small sounds instead of words on a screen: it heard you and it's on it (rising), it's ready for what you'll say
 * (one note), it stopped or stopped listening (falling), it didn't catch that (low). Quiet sine tones, made as they're
 * played: nothing to fetch.
 */

export type Chime = 'heard' | 'ready' | 'stopped' | 'missed';

const NOTES: Readonly<Record<Chime, readonly number[]>> = {
  heard: [660, 880],
  ready: [740],
  stopped: [660, 440],
  missed: [330, 294],
};

const NOTE_S = 0.085;
const VOLUME = 0.05;

export function chime(context: AudioContext | undefined, which: Chime): void {
  if (context?.state !== 'running') return;
  const start = context.currentTime + 0.01;
  NOTES[which].forEach((hz, i) => {
    const at = start + i * NOTE_S;
    const tone = context.createOscillator();
    const level = context.createGain();
    tone.type = 'sine';
    tone.frequency.value = hz;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(VOLUME, at + 0.01);
    level.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_S * 1.6);
    tone.connect(level).connect(context.destination);
    tone.start(at);
    tone.stop(at + NOTE_S * 1.7);
  });
}
