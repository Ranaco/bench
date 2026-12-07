import { describe, expect, it } from 'vitest';
import { amountOf, searchParts, termsOf, valueText } from './partSearch';
import { PALETTE } from './catalog';

const titles = (query: string, kinds = PALETTE) => searchParts(query, kinds).map((choice) => choice.title);

describe('finding a part', () => {
  it('finds a part by its name, or the start of it', () => {
    expect(titles('resistor')[0]).toBe('Resistor');
    expect(titles('resi')[0]).toBe('Resistor');
    expect(titles('esp')[0]).toBe('ESP32 board');
  });

  it('finds a part by the plain words people use for it', () => {
    expect(titles('light')[0]).toBe('LED');
    expect(titles('pot')[0]).toBe('Knob');
    expect(titles('brain')).toEqual(['ESP32 board']);
    expect(titles('h bridge')[0]).toBe('Motor driver');
    expect(titles('gnd')).toEqual(['Ground']);
  });

  it('needs every word to match: two words narrow, never widen', () => {
    expect(titles('red led')).toEqual(['LED']);
    expect(titles('red motor')).toEqual([]);
  });

  it('gives a resistor already set to the value typed, however it is written', () => {
    for (const typed of ['1k', '1 k', '1000', '1kΩ', '1k ohm resistor', '1000 ohms']) {
      const [first] = searchParts(typed, PALETTE);
      expect(first.kind, typed).toBe('resistor');
      expect(first.props.ohms, typed).toBe(1000);
      expect(first.title, typed).toBe('Resistor, 1 kΩ');
    }
    expect(searchParts('4.7k', PALETTE)[0].props.ohms).toBe(4700);
    expect(searchParts('2k2', PALETTE)[0].props.ohms).toBe(2200);
  });

  it('offers only the values Bench has: no 1.2 kΩ in the kit', () => {
    expect(titles('1.2k')).toEqual([]);
  });

  it('gives a capacitor by its size, a battery by its volts, a motor by its model', () => {
    expect(searchParts('470uf', PALETTE)[0]).toMatchObject({ kind: 'capacitor', props: { uf: 470 } });
    expect(searchParts('9v', PALETTE)[0]).toMatchObject({ kind: 'battery', props: { supply: '9v' } });
    expect(searchParts('6v', PALETTE)[0]).toMatchObject({ kind: 'battery', props: { supply: '4aa' } });
    expect(searchParts('usb', PALETTE)[0]).toMatchObject({ kind: 'battery', props: { supply: 'usb' } });
    expect(searchParts('tt', PALETTE)[0]).toMatchObject({ kind: 'motor', props: { model: 'tt' } });
  });

  it("doesn't take a bare number for a battery's volts", () => {
    expect(searchParts('9', PALETTE).some((choice) => choice.kind === 'battery')).toBe(false);
  });

  it("only finds the parts on offer (a lesson's)", () => {
    expect(titles('light', ['battery', 'resistor'])).toEqual([]);
    expect(titles('1k', ['battery', 'led'])).toEqual([]);
  });

  it('finds nothing for nothing, and never a junction', () => {
    expect(titles('   ')).toEqual([]);
    expect(titles('junction', [...PALETTE, 'junction'])).toEqual([]);
  });
});

describe('reading a typed value', () => {
  it('reads sizes the way they are printed', () => {
    expect(amountOf('470')).toEqual({ number: 470, unit: undefined });
    expect(amountOf('4.7k')).toEqual({ number: 4700, unit: 'ohm' });
    expect(amountOf('2k2')).toEqual({ number: 2200, unit: 'ohm' });
    expect(amountOf('1m')).toEqual({ number: 1e6, unit: 'ohm' });
    expect(amountOf('100uf')).toEqual({ number: 100, unit: 'uf' });
    expect(amountOf('9v')).toEqual({ number: 9, unit: 'v' });
  });

  it("isn't fooled by words, or by a prefix that's not on offer", () => {
    expect(amountOf('led')).toBeUndefined();
    expect(amountOf('1kv')).toBeUndefined();
    expect(amountOf('2.2k2')).toBeUndefined();
  });

  it('keeps a unit with its number', () => {
    expect(termsOf('1 k resistor')).toEqual(['1k', 'resistor']);
    expect(termsOf('470 uF, cap')).toEqual(['470uf', 'cap']);
  });
});

describe("a part's value in words", () => {
  it('says the value a part has, or its default', () => {
    expect(valueText('resistor', { ohms: 4700 })).toBe('4.7 kΩ');
    expect(valueText('resistor', {})).toBe('330 Ω');
    expect(valueText('capacitor', { uf: 220 })).toBe('220 µF');
    expect(valueText('battery', { supply: '4aa' })).toBe('4 × AA, 6 V');
    expect(valueText('battery', { supply: '9v' })).toBe('9 V battery');
    expect(valueText('motor', { model: 'tt' })).toBe('TT gear motor');
    expect(valueText('led', {})).toBeUndefined();
  });
});
