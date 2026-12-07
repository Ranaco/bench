import { describe, expect, it } from 'vitest';
import { addWire, EMPTY_BOARD } from './board';
import { ledLoop, place } from './fixtures';
import { netOfWire, pinText } from './net';

describe('the net a wire is on', () => {
  it('is every wire and pin joined to it, and nothing else', () => {
    const { board, battery, led, ground } = ledLoop(330);
    // The wire from the LED's cathode to the battery's minus: the minus, the ground and their wires.
    const cathode = board.wires.find((wire) => wire.a.part === led && wire.a.pin === 'cathode');
    const net = netOfWire(board, cathode?.id ?? '');
    expect(net?.wires).toHaveLength(2);
    expect(net?.pins).toEqual([
      { part: battery, pin: 'minus' },
      { part: led, pin: 'cathode' },
      { part: ground, pin: 'pin' },
    ]);
  });

  it('reaches through a junction, without counting the junction', () => {
    // Resistor to a junction, the junction on to an LED and a capacitor.
    const resistor = place(EMPTY_BOARD, 'resistor');
    const led = place(resistor.board, 'led', 200, 0);
    const cap = place(led.board, 'capacitor', 200, 200);
    const junction = place(cap.board, 'junction', 100, 0);
    let board = addWire(junction.board, { part: resistor.id, pin: 'b' }, { part: junction.id, pin: 'pin' });
    board = addWire(board, { part: junction.id, pin: 'pin' }, { part: led.id, pin: 'anode' });
    board = addWire(board, { part: junction.id, pin: 'pin' }, { part: cap.id, pin: 'plus' });
    const net = netOfWire(board, board.wires[2].id);
    expect(net?.pins).toEqual([
      { part: resistor.id, pin: 'b' },
      { part: led.id, pin: 'anode' },
      { part: cap.id, pin: 'plus' },
    ]);
    expect(net?.wires).toHaveLength(3);
  });

  it('is nothing for a wire that is not there', () => {
    expect(netOfWire(ledLoop(330).board, 'nope')).toBeUndefined();
  });

  it('names a pin as the board does', () => {
    const { board, led } = ledLoop(330);
    expect(pinText(board, { part: led, pin: 'anode' })).toMatch(/^D1 anode/);
  });
});
