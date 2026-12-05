import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SingleFlight } from '../singleFlight';

/** A task that resolves when told to, counting how often it started. */
function gate() {
  let open!: (value: string) => void;
  const done = new Promise<string>((resolve) => (open = resolve));
  return { done, open };
}

describe('SingleFlight', () => {
  it('shares a run asked for twice', async () => {
    const flight = new SingleFlight<number, string>();
    const g = gate();
    let starts = 0;
    const task = () => {
      starts += 1;
      return g.done;
    };
    const a = flight.run(1, 'normal', task);
    const b = flight.run(1, 'normal', task);
    assert.equal(a, b);
    g.open('ok');
    assert.deepEqual(await Promise.all([a, b]), ['ok', 'ok']);
    assert.equal(starts, 1);
    assert.equal(flight.isRunning(), false);
  });

  it('runs a different request after the running one, never alongside it', async () => {
    const flight = new SingleFlight<number, string>();
    const order: string[] = [];
    const first = gate();
    const a = flight.run(1, 'normal', async () => {
      order.push('a start');
      const value = await first.done;
      order.push('a end');
      return value;
    });
    const b = flight.run(1, 'full', async () => {
      order.push('b start');
      return 'b';
    });
    await Promise.resolve();
    assert.deepEqual(order, ['a start']);
    first.open('a');
    assert.equal(await b, 'b');
    assert.equal(await a, 'a');
    assert.deepEqual(order, ['a start', 'a end', 'b start']);
  });

  it('keeps keys independent and lets a failed run be retried', async () => {
    const flight = new SingleFlight<number, string>();
    await assert.rejects(flight.run(1, 't', async () => Promise.reject(new Error('offline'))), /offline/);
    assert.equal(await flight.run(1, 't', async () => 'retried'), 'retried');
    const [x, y] = await Promise.all([flight.run(1, 't', async () => 'one'), flight.run(2, 't', async () => 'two')]);
    assert.deepEqual([x, y], ['one', 'two']);
  });
});
