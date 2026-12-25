import { describe, expect, it } from 'vitest';
import { EMPTY_BOARD, removePart } from './board';
import { place } from './fixtures';
import { NOTHING, only } from './selection';
import { chipsOn, NOT_WORKING, offered, onBoard, pickedAlone, takeUp, type Working } from './working';

/** A car's ESP32, a remote's ESP32, the remote's thumbstick, a resistor, and a ground (wiring: no code). */
function remoteAndCar() {
  let board = EMPTY_BOARD;
  const add = (kind: Parameters<typeof place>[1]) => {
    const made = place(board, kind);
    board = made.board;
    return made.id;
  };
  const car = add('esp32');
  const remote = add('esp32');
  const stick = add('joystick');
  const resistor = add('resistor');
  const ground = add('ground');
  return { board, car, remote, stick, resistor, ground };
}

describe('what you’re working on', () => {
  it('is the board’s first ESP32 until one has been asked for, and no part’s source', () => {
    const { board, car } = remoteAndCar();
    expect(onBoard(NOT_WORKING, board).chip?.id).toBe(car);
    expect(onBoard(NOT_WORKING, board).part).toBeUndefined();
  });

  it('has no chip on a board with no ESP32', () => {
    const { board, car, remote } = remoteAndCar();
    expect(onBoard(NOT_WORKING, removePart(removePart(board, car), remote)).chip).toBeUndefined();
  });

  it('takes up the ESP32 whose program was asked for, and leaves the source that was open', () => {
    const { board, remote, resistor } = remoteAndCar();
    const working = takeUp(takeUp(NOT_WORKING, board, resistor, 'source'), board, remote, 'program');
    expect(onBoard(working, board).chip?.id).toBe(remote);
    expect(onBoard(working, board).part?.id).toBe(resistor);
  });

  it('takes up the part whose source was asked for, and leaves the chip', () => {
    const { board, car, remote, stick } = remoteAndCar();
    let working = takeUp(NOT_WORKING, board, remote, 'program');
    working = takeUp(working, board, stick, 'source');
    expect(working).toEqual({ chip: remote, part: stick });
    // An ESP32's source (its radio, say) is asked for without its program: the Serial Monitor stays where it was.
    working = takeUp(working, board, car, 'source');
    expect(working).toEqual({ chip: remote, part: car });
  });

  it('is changed by nothing but being asked: there’s no selection in it', () => {
    // The whole rule: what's picked on the board is no part of what's kept, so no pick can move it.
    const { board, remote } = remoteAndCar();
    const working = takeUp(NOT_WORKING, board, remote, 'program');
    expect(Object.keys(working).sort()).toEqual(['chip', 'part']);
  });

  it('doesn’t take up a part for what it hasn’t got', () => {
    const { board, remote, resistor, ground } = remoteAndCar();
    const working = takeUp(NOT_WORKING, board, remote, 'program');
    expect(takeUp(working, board, resistor, 'program')).toBe(working);
    expect(takeUp(working, board, ground, 'source')).toBe(working);
    expect(takeUp(working, board, 'gone', 'program')).toBe(working);
  });

  it('is the same object when asked for what it already has', () => {
    const { board, remote } = remoteAndCar();
    const working = takeUp(NOT_WORKING, board, remote, 'program');
    expect(takeUp(working, board, remote, 'program')).toBe(working);
  });

  it('goes to the first ESP32 left when its chip is deleted, and back when undo brings it back', () => {
    const { board, car, remote } = remoteAndCar();
    const working = takeUp(takeUp(NOT_WORKING, board, remote, 'program'), board, remote, 'source');
    const without = removePart(board, remote);
    expect(onBoard(working, without).chip?.id).toBe(car);
    expect(onBoard(working, without).part).toBeUndefined();
    expect(onBoard(working, board).chip?.id).toBe(remote);
    expect(onBoard(working, board).part?.id).toBe(remote);
  });

  it('never takes a part that isn’t an ESP32 for the chip, whatever was kept', () => {
    const { board, car, resistor } = remoteAndCar();
    const stale: Working = { chip: resistor, part: resistor };
    expect(onBoard(stale, board).chip?.id).toBe(car);
    expect(onBoard(stale, board).part?.id).toBe(resistor);
  });

  it('lists the board’s ESP32s in the order they were added', () => {
    const { board, car, remote } = remoteAndCar();
    expect(chipsOn(board).map((chip) => chip.id)).toEqual([car, remote]);
  });
});

describe('the part picked alone', () => {
  it('is the one part picked, with nothing beside it', () => {
    const { remote, stick } = remoteAndCar();
    expect(pickedAlone(only('part', remote))).toBe(remote);
    expect(pickedAlone(NOTHING)).toBeUndefined();
    expect(pickedAlone({ parts: [remote, stick], wires: [], boards: [] })).toBeUndefined();
    expect(pickedAlone({ parts: [remote], wires: ['w1'], boards: [] })).toBeUndefined();
  });
});

describe('what the Code window offers to show', () => {
  it('is the picked part’s source, when that isn’t the one open', () => {
    const { board, remote, stick } = remoteAndCar();
    const open = board.parts.find((p) => p.id === remote);
    expect(offered(board, only('part', stick), open)?.id).toBe(stick);
    expect(offered(board, only('part', stick), undefined)?.id).toBe(stick);
  });

  it('is nothing for the part already open, for wiring, or with nothing picked alone', () => {
    const { board, remote, stick, ground } = remoteAndCar();
    const open = board.parts.find((p) => p.id === remote);
    expect(offered(board, only('part', remote), open)).toBeUndefined();
    expect(offered(board, only('part', ground), open)).toBeUndefined();
    expect(offered(board, NOTHING, open)).toBeUndefined();
    expect(offered(board, { parts: [remote, stick], wires: [], boards: [] }, open)).toBeUndefined();
  });
});
