import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { PendingWrite } from './pending-write';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('writes once, after the last change settles', () => {
  const pending = new PendingWrite();
  const wrote: string[] = [];
  pending.schedule(() => wrote.push('a'), 400);
  vi.advanceTimersByTime(300);
  pending.schedule(() => wrote.push('ab'), 400);
  vi.advanceTimersByTime(300);
  expect(wrote).toEqual([]);
  vi.advanceTimersByTime(100);
  expect(wrote).toEqual(['ab']);
});

it('flush writes at once what was still waiting, and only once', () => {
  const pending = new PendingWrite();
  const write = vi.fn();
  pending.schedule(write, 400);
  pending.flush();
  pending.flush();
  vi.advanceTimersByTime(1000);
  expect(write).toHaveBeenCalledTimes(1);
});

it('cancel drops it', () => {
  const pending = new PendingWrite();
  const write = vi.fn();
  pending.schedule(write, 400);
  pending.cancel();
  pending.flush();
  vi.advanceTimersByTime(1000);
  expect(write).not.toHaveBeenCalled();
});
