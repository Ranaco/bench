import { describe, expect, it } from 'vitest';
import { Relay, type Order, type TabLink } from './relay';

/** A tab that answers every order straight away, or never. */
function tab(relay: Relay, answers = true) {
  const orders: Order[] = [];
  const link: TabLink = {
    send(order) {
      orders.push(order);
      if (answers) {
        queueMicrotask(() => {
          relay.answered({ id: order.id, ok: true, steps: [{ line: order.lines[0] ?? '', ok: true, says: 'done' }] });
        });
      }
    },
  };
  return { link, orders };
}

describe('the control relay', () => {
  it('says there’s no Bench tab when none is open', async () => {
    const answer = await new Relay().send(['read'], 'normal', 1000);
    expect(answer.ok).toBe(false);
    expect(answer.steps[0].says).toMatch(/^No Bench tab is open/);
  });

  it('sends to the tab on show that had focus last, never to two', async () => {
    const relay = new Relay();
    const back = tab(relay);
    const front = tab(relay);
    const hidden = tab(relay);
    relay.hello({ tab: 'back', visible: true, focusedAt: 100 }, back.link, true);
    relay.hello({ tab: 'front', visible: true, focusedAt: 200 }, front.link, true);
    relay.hello({ tab: 'hidden', visible: false, focusedAt: 300 }, hidden.link, true);
    const answer = await relay.send(['add led'], 'fast', 1000);
    expect(answer.ok).toBe(true);
    expect([back.orders.length, front.orders.length, hidden.orders.length]).toEqual([0, 1, 0]);
    expect(front.orders[0]).toMatchObject({ lines: ['add led'], speed: 'fast' });
  });

  it('gives up after its time, saying so', async () => {
    const relay = new Relay();
    relay.hello({ tab: 'slow', visible: true, focusedAt: 1 }, tab(relay, false).link, true);
    const answer = await relay.send(['read'], 'normal', 20);
    expect(answer.ok).toBe(false);
    expect(answer.steps[0].says).toMatch(/didn't answer/);
  });

  it('says so when the tab reloads or closes in the middle of a command', async () => {
    const relay = new Relay();
    const first = tab(relay, false);
    relay.hello({ tab: 't1', visible: true, focusedAt: 1 }, first.link, true);
    const reloaded = relay.send(['add led'], 'normal', 1000);
    relay.hello({ tab: 't1', visible: true, focusedAt: 2 }, tab(relay, false).link, true);
    expect((await reloaded).steps[0].says).toMatch(/reloaded in the middle/);

    const second = tab(relay, false);
    relay.hello({ tab: 't2', visible: true, focusedAt: 3 }, second.link, true);
    const closed = relay.send(['add led'], 'normal', 1000);
    relay.gone(second.link);
    expect((await closed).steps[0].says).toMatch(/closed in the middle/);
  });
});
