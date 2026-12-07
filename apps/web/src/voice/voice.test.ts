import { describe, expect, it } from 'vitest';
import { SentenceFeed, speakable, spokenStep } from './sentences';
import { asksAction, asksFresh, asksHalt, asksSleep, calledFor, unfinished, wordCount, words, worthSending } from './wake';

describe('saying an answer as it comes', () => {
  it('gives each sentence once it’s whole, and the rest at the end', () => {
    const feed = new SentenceFeed();
    expect(feed.take('I’ll put an LED')).toEqual([]);
    expect(feed.take('I’ll put an LED on the breadboard. Then a resis')).toEqual(['I’ll put an LED on the breadboard.']);
    expect(feed.take('I’ll put an LED on the breadboard. Then a resistor to limit the current! It')).toEqual(['Then a resistor to limit the current!']);
    expect(feed.rest('I’ll put an LED on the breadboard. Then a resistor to limit the current! It glows at 9.4 milliamps')).toEqual(['It glows at 9.4 milliamps']);
  });

  it('keeps a short sentence for the next, and doesn’t cut at a decimal point', () => {
    const feed = new SentenceFeed();
    expect(feed.take('Right. The LED drops 2.1 volts here. ')).toEqual(['Right. The LED drops 2.1 volts here.']);
  });

  it('cuts at a paragraph’s end', () => {
    const feed = new SentenceFeed();
    expect(feed.take('Done, the board is ready\n\nNext')).toEqual(['Done, the board is ready']);
  });

  it('says nothing again of an answer given before it was here', () => {
    const feed = new SentenceFeed();
    feed.skip('Already said this part. ');
    expect(feed.take('Already said this part. And now this new sentence. ')).toEqual(['And now this new sentence.']);
  });

  it('says what the hand is doing as a person would, without labels', () => {
    expect(spokenStep('Adding led D1')).toBe('Adding the LED');
    expect(spokenStep('Adding resistor R2')).toBe('Adding the resistor');
    expect(spokenStep('Wiring D1 anode to BB1 c12')).toBe('Wiring it up');
    expect(spokenStep('Drawing a breadboard, 84 × 54.6 mm')).toBe('Drawing a breadboard');
    expect(spokenStep('Drawing a pcb, 50 × 50 mm')).toBe('Drawing a PCB');
    expect(spokenStep('Drawing a track from USB1.vbus to R1.a')).toBe('Drawing a track');
    expect(spokenStep('Something new')).toBeUndefined();
  });

  it('reads markdown, links and paths as words', () => {
    expect(speakable('**Done**: see `R1` -> [the docs](https://x.io/a)')).toBe('Done: see R1 to the docs');
    expect(speakable('I changed C:\\code\\bench\\apps\\web\\src\\App.tsx and https://example.com/x')).toBe('I changed App.tsx and a link');
    expect(speakable('- first\n- second')).toBe('first second');
  });
});

describe('hearing its name', () => {
  it('takes what follows its name, however Whisper spells it after a greeting', () => {
    expect(calledFor('Hey Claude, add an LED.')).toBe('add an LED.');
    expect(calledFor(' hey cloud add a 330 ohm resistor')).toBe('add a 330 ohm resistor');
    expect(calledFor('Okay, Claude. Read the board.')).toBe('Read the board.');
    expect(calledFor('Claude, what does this resistor do?')).toBe('what does this resistor do?');
    expect(calledFor('Claude can you read the board')).toBe('can you read the board');
  });

  it('notices its name said on its own', () => {
    expect(calledFor('Hey Claude.')).toBe('');
  });

  it('lets go of everything else', () => {
    expect(calledFor('Cloud storage is cheap these days.')).toBeUndefined();
    expect(calledFor('I asked Claude yesterday about it')).toBeUndefined();
    expect(calledFor('[BLANK_AUDIO]')).toBeUndefined();
    expect(calledFor('Hey cloudy skies today')).toBeUndefined();
  });

  it('knows a request for a new conversation, and nothing else for one', () => {
    expect(asksFresh('New conversation.')).toBe(true);
    expect(asksFresh("let's start over")).toBe(true);
    expect(asksFresh('Start a new conversation!')).toBe(true);
    expect(asksFresh('start over with the resistor on the left')).toBe(false);
    expect(asksFresh('add a new LED')).toBe(false);
  });

  it('waits for the rest of a thought, as a person would', () => {
    expect(unfinished('So, um...')).toBe(true);
    expect(unfinished('Okay so')).toBe(true);
    expect(unfinished('Put a resistor next to the')).toBe(true);
    expect(unfinished('Do this via type C connector and')).toBe(true);
    expect(unfinished('Do this via type C connector.')).toBe(false);
    expect(unfinished('Can you draw a board for me with a PCB?')).toBe(false);
    expect(unfinished('Add a second resistor for the other LED and wire it in?')).toBe(false);
    expect(unfinished('So, um.')).toBe(true);
  });

  it('answers "Sure." to being asked to do something, not to a question', () => {
    expect(asksAction('Can you draw a board for me with a PCB?')).toBe(true);
    expect(asksAction('Add a 330 ohm resistor')).toBe(true);
    expect(asksAction('What is the resistor for?')).toBe(false);
    expect(asksAction('Why is it dark?')).toBe(false);
  });

  it('knows being told to stop, and counts words', () => {
    expect(asksHalt('Stop.')).toBe(true);
    expect(asksHalt('okay, wait')).toBe(true);
    expect(asksHalt('never mind')).toBe(true);
    expect(asksHalt('stop the motor when the button is pressed')).toBe(false);
    expect(wordCount('Can you draw a board for me?')).toBe(7);
    expect(wordCount('(chirping)')).toBe(1);
    expect(wordCount(words('(chirping)'))).toBe(0);
  });

  it('knows being asked to stop listening', () => {
    expect(asksSleep('Stop listening.')).toBe(true);
    expect(asksSleep('go to sleep please')).toBe(true);
    expect(asksSleep('stop listening to the resistor')).toBe(false);
  });

  it('drops what Whisper writes for noise', () => {
    expect(words('(upbeat music) [BLANK_AUDIO] hello')).toBe('hello');
    expect(worthSending('Thank you.')).toBe(false);
    expect(worthSending('')).toBe(false);
    expect(worthSending('Add an LED')).toBe(true);
  });
});
