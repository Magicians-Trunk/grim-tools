import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { personStop } from './person-stop.ts';

afterEach(() => vi.restoreAllMocks());

/** Sends a Ctrl+C to the last that listens for one. */
const interrupt = () => process.listeners('SIGINT').at(-1)!('SIGINT');

describe('personStop', () => {
  it('gives the signals back on the first one while no tool runs, so the next ends the command', () => {
    const listening = process.listenerCount('SIGINT');
    const person = personStop();
    person.listen();
    expect(process.listenerCount('SIGINT')).toBe(listening + 1);
    interrupt();
    expect(person.stop.aborted).toBe(true);
    expect(person.quit.aborted).toBe(false);
    expect(process.listenerCount('SIGINT')).toBe(listening);
  });

  it('keeps them while a tool runs, ends it at once on the second, and gives them back after it', async () => {
    const listening = process.listenerCount('SIGINT');
    const person = personStop();
    person.listen();
    const tool = Promise.withResolvers<number>();
    const running = person.during(() => tool.promise);
    interrupt();
    expect(person.quit.aborted).toBe(false);
    interrupt();
    expect(person.quit.aborted).toBe(true);
    tool.resolve(1);
    expect(await running).toBe(1);
    expect(process.listenerCount('SIGINT')).toBe(listening);
  });

  it('listens on after a tool that no stop ended', async () => {
    const listening = process.listenerCount('SIGINT');
    const person = personStop();
    person.listen();
    await person.during(async () => {});
    expect(process.listenerCount('SIGINT')).toBe(listening + 1);
    person.leave();
    expect(process.listenerCount('SIGINT')).toBe(listening);
  });
});
