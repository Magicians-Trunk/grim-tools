import { EventEmitter, once } from 'node:events';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { KILL_GRACE_MS, machineTools, TASKKILL } from './machine-tools.ts';
import { reasonOf, TOOL_WORDS } from './tools.ts';

// The disk is in memory, and no test starts a process: `spawn` hands back a child that the test
// ends itself, and a signal to its process group goes to a spy.
const memory = await vi.hoisted(async () =>
  (await import('@magicians/test-utils/memory-fs')).memoryFs(),
);
vi.mock('@magicians/filesystem/disk', () => ({ disk: memory.calls }));

/** The process ID of each child the test starts. */
const PID = 4242;

/** A stream of what a child prints, which the test pushes bytes into. */
const printing = () => new Readable({ read: () => {} });

/**
 * A child process as the test drives it: what it prints, and how it ends. Like a real one, its
 * streams stay open when it is signalled, as long as a process it started holds them.
 */
class FakeChild extends EventEmitter {
  /** None for a tool that never started. */
  pid: number | undefined = PID;
  /** What the run gives the tool to read. */
  readonly stdin = new PassThrough();
  readonly stdout = printing();
  readonly stderr = printing();

  /**
   * Ends what it prints, and closes with `code` once the run has had all of it, as a real child's
   * streams end before it closes.
   */
  closeAfterOutput(code: number) {
    let open = 2;
    const ended = () => {
      open -= 1;
      if (open === 0) {
        this.emit('close', code, null);
      }
    };
    this.stdout.once('end', ended);
    this.stderr.once('end', ended);
    this.stdout.push(null);
    this.stderr.push(null);
  }
}

/** A child the test starts, and what it does once the tool listens to it. */
interface Starting {
  child: FakeChild;
  does: (child: FakeChild) => void | Promise<void>;
}

const started = vi.hoisted(() => ({
  children: [] as Starting[],
  calls: [] as unknown[][],
  /** Each other process started, such as taskkill, which the test only listens to. */
  others: [] as import('node:events').EventEmitter[],
}));
vi.mock('node:child_process', () => ({
  spawn: (...args: unknown[]) => {
    started.calls.push(args);
    const starting = started.children.shift();
    if (starting === undefined) {
      const other = new EventEmitter();
      started.others.push(other);
      return other;
    }
    queueMicrotask(() => void starting.does(starting.child));
    return starting.child;
  },
}));

/** The signals sent to process groups, each as `process.kill` took it. */
let signals: [number, string][];
/** The spy on `process.kill`, which signals no real process. */
let kill: MockInstance<typeof process.kill>;
beforeEach(() => {
  signals = [];
  kill = vi.spyOn(process, 'kill').mockImplementation((pid: number, signal?: string | number) => {
    signals.push([pid, String(signal)]);
    return true;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** What a run printed, its two streams kept apart. */
function heard() {
  const kept = { out: '', err: '' };
  return {
    kept,
    output: {
      out: (text: string) => (kept.out += text),
      err: (text: string) => (kept.err += text),
    },
  };
}

/** The caller's end, which each test that quits makes again. */
let quit = new AbortController();
beforeEach(() => void (quit = new AbortController()));

/** The machine's tools, which end as `quit` does. */
const toolsOf = () => machineTools({ words: TOOL_WORDS, quit: quit.signal });

/** The tools of a run that never quits. */
const tools = machineTools({ words: TOOL_WORDS });

/** Runs a tool, in a folder that is there, on a child that does what `does` makes it do. */
function runWith(does: Starting['does'], stop = GOING, folder = memory.folder()) {
  const child = new FakeChild();
  started.children.push({ child, does });
  const { kept, output } = heard();
  const place = { folder, environment: { X: '1' } };
  const ended = toolsOf().run({ program: '/bin/tool', args: ['a b'], place }, stop, output);
  return { child, kept, ended };
}

/** A Stop that the person never chooses. */
const GOING = new AbortController().signal;

const bytes = (text: string) => Buffer.from(text, 'utf8');

/** A run's words, as GrimSpec says them. */
const SIGNAL = TOOL_WORDS.signal({ program: '/bin/tool', signal: 'SIGTERM' });

describe("the machine's tools for the post nodes", () => {
  it('runs the tool by its path in its folder, as the leader of its own process group', async () => {
    const work = memory.folder();
    const { kept, ended } = runWith(
      (child) => {
        child.stdout.push(bytes('one\n'));
        child.stderr.push(bytes('two\n'));
        child.closeAfterOutput(2);
      },
      GOING,
      work,
    );
    expect(await ended).toEqual({ exitCode: 2 });
    expect(kept).toEqual({ out: 'one\n', err: 'two\n' });
    const [program, args, options] = started.calls.at(-1)!;
    expect([program, args]).toEqual(['/bin/tool', ['a b']]);
    expect(options).toMatchObject({
      cwd: work,
      env: { ...process.env, X: '1' },
      // The tool has nothing to read, so its stdin is the system's null device.
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
  });

  it('keeps a character whole that comes in two pieces', async () => {
    const accent = bytes('é');
    const { kept, ended } = runWith((child) => {
      child.stdout.push(accent.subarray(0, 1));
      child.stdout.push(accent.subarray(1));
      child.closeAfterOutput(0);
    });
    await ended;
    expect(kept.out).toBe('é');
  });

  it('fails a tool that a signal ends, or that ends with no code, and says so', async () => {
    const signalled = runWith((child) => void child.emit('close', null, 'SIGTERM'));
    expect(await signalled.ended).toEqual({ exitCode: EXIT.failed });
    expect(signalled.kept.err).toBe(`${SIGNAL}\n`);
    const codeless = runWith((child) => void child.emit('close', null, null));
    expect(await codeless.ended).toEqual({ exitCode: EXIT.failed });
    expect(codeless.kept.err).toBe('');
  });

  it.each([
    ['ENOENT', EXIT.notFound],
    ['EACCES', EXIT.denied],
    ['EPERM', EXIT.denied],
    ['E2BIG', EXIT.failed],
  ])(
    "gives a tool that doesn't start for %s the house exit code %i, and says why",
    async (code, exitCode) => {
      const refused = Object.assign(new Error(`spawn /bin/tool ${code}`), { code });
      const { kept, ended } = runWith((child) => {
        child.emit('error', refused);
        child.emit('close', -2, null);
      });
      expect(await ended).toEqual({ exitCode });
      expect(kept.err).toBe(
        `${TOOL_WORDS.notStarted({ program: '/bin/tool', reason: `spawn /bin/tool ${code}` })}\n`,
      );
    },
  );

  it('lists the files under the output folder, and reads one', async () => {
    const out = memory.folder();
    memory.write(join(out, 'p.md'), '#');
    memory.mkdir(join(out, 'site'));
    memory.write(join(out, 'site', 'index.html'), '<p>');
    memory.link(join(out, 'p.md'), join(out, 'also.md'));
    const listed = await tools.list(out);
    expect(listed.files.toSorted()).toEqual(['p.md', join('site', 'index.html')]);
    expect(listed.unread).toEqual([]);
    expect(await tools.read(join(out, 'p.md'))).toBe('#');
  });

  it('lists more files, and more folders that it leaves out, than one call takes arguments', async () => {
    const count = 200_000;
    const out = memory.folder();
    memory.mkdir(join(out, 'many'));
    memory.write(join(out, 'p.md'), '#');
    const entries = [...(await memory.calls.readdir(out, { withFileTypes: true }))].flatMap(
      (entry) => (typeof entry === 'object' && 'isFile' in entry ? [entry] : []),
    );
    const folder = entries.find((entry) => entry.isDirectory());
    const file = entries.find((entry) => entry.isFile());
    const refused = new Error('No.');
    vi.spyOn(memory.calls, 'readdir')
      .mockResolvedValueOnce([folder!])
      .mockResolvedValueOnce([
        ...Array.from({ length: count }, () => file!),
        ...Array.from({ length: count }, () => folder!),
      ])
      .mockRejectedValue(refused);
    const { files, unread } = await tools.list(out);
    expect([files.length, unread.length]).toEqual([count, count]);
    expect(files[0]).toBe(join('many', 'p.md'));
  });

  it("leaves out a folder it can't read, says why, and lists the rest", async () => {
    const out = memory.folder();
    memory.write(join(out, 'p.md'), '#');
    memory.mkdir(join(out, 'Library'));
    memory.write(join(out, 'Library', 'secret'), '');
    memory.chmod(join(out, 'Library'), 0o000);
    const listed = await tools.list(out);
    memory.chmod(join(out, 'Library'), 0o755);
    expect(listed.files).toEqual(['p.md']);
    expect(listed.unread).toEqual([
      expect.stringMatching(new RegExp(`^The files of ${join(out, 'Library')} are left out: .+`)),
    ]);
  });

  it('runs no tool without its full path, and starts nothing', async () => {
    const calls = started.calls.length;
    const { kept, output } = heard();
    expect(
      await tools.run(
        { program: 'pandoc', args: [], place: { folder: memory.folder(), environment: {} } },
        GOING,
        output,
      ),
    ).toEqual({ exitCode: EXIT.failed });
    expect(kept.err).toBe(`${TOOL_WORDS.notFullPath({ program: 'pandoc' })}\n`);
    expect(started.calls).toHaveLength(calls);
  });

  it('runs /bin/sh on Linux and a Mac, and refuses it on Windows, with the reason', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    const place = { folder: memory.folder(), environment: {} };
    const call = { program: '/bin/sh', args: ['-c', 'cat a | wc'], place };
    started.children.push({ child: new FakeChild(), does: (child) => child.closeAfterOutput(0) });
    expect(await tools.run(call, GOING, heard().output)).toEqual({ exitCode: 0 });
    const calls = started.calls.length;
    const { kept, output } = heard();
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      expect(await tools.run(call, GOING, output)).toEqual({ exitCode: EXIT.failed });
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
    expect(kept.err).toBe(
      'Windows has no /bin/sh, so the node did not run. Where shell is on, turn it off. Then give a tool of Windows by its full path. cmd.exe does not take the place of /bin/sh, since it can read the name of a file as a command.\n',
    );
    expect(started.calls).toHaveLength(calls);
  });

  it('runs no tool in a folder that is not there, or is a file, and says the folder is why', async () => {
    const calls = started.calls.length;
    const gone = join(memory.folder(), 'gone');
    const missing = heard();
    expect(
      await tools.run(
        { program: '/bin/tool', args: [], place: { folder: gone, environment: {} } },
        GOING,
        missing.output,
      ),
    ).toEqual({ exitCode: EXIT.notFound });
    expect(missing.kept.err).toMatch(new RegExp(`^/bin/tool can't run in ${gone}: .+\\n$`));
    const file = join(memory.folder(), 'file');
    memory.write(file, '');
    const filed = heard();
    expect(
      await tools.run(
        { program: '/bin/tool', args: [], place: { folder: file, environment: {} } },
        GOING,
        filed.output,
      ),
    ).toEqual({ exitCode: EXIT.failed });
    expect(filed.kept.err).toBe(
      `${TOOL_WORDS.noFolder({
        program: '/bin/tool',
        folder: file,
        reason: TOOL_WORDS.notAFolder({ folder: file }),
      })}\n`,
    );
    expect(started.calls).toHaveLength(calls);
  });

  it('asks the whole group to end on a Stop, and fails the run with the reason', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const { kept, ended } = runWith(async (running) => {
      const printed = once(running.stdout, 'data');
      running.stdout.push(bytes('one\n'));
      await printed;
      stop.abort('stopped');
      running.emit('close', 0, null);
    }, stop.signal);
    expect(await ended).toEqual({ exitCode: EXIT.failed, endedBy: 'stopped' });
    // The SIGKILL ends each process that the tool started and that ignored the first signal.
    expect(signals).toEqual([
      [-PID, 'SIGTERM'],
      [-PID, 'SIGKILL'],
    ]);
    expect(vi.getTimerCount()).toBe(0);
    expect(kept.out).toBe('one\n');
  });

  it('signals nothing on a Stop before the tool started, and ends as it fails to start', async () => {
    const stop = new AbortController();
    const { kept, ended } = runWith((child) => {
      child.pid = undefined;
      stop.abort('stopped');
      child.emit('error', Object.assign(new Error('spawn /bin/tool ENOENT'), { code: 'ENOENT' }));
    }, stop.signal);
    expect(await ended).toEqual({ exitCode: EXIT.failed, endedBy: 'stopped' });
    expect(signals).toEqual([]);
    expect(kept.err).toContain('ENOENT');
  });

  it('starts nothing once the run has stopped, and gives the reason', async () => {
    const calls = started.calls.length;
    const stop = new AbortController();
    stop.abort('timedOut');
    const { output } = heard();
    expect(
      await tools.run(
        { program: '/bin/tool', args: [], place: { folder: memory.folder(), environment: {} } },
        stop.signal,
        output,
      ),
    ).toEqual({ exitCode: EXIT.failed, endedBy: 'timedOut' });
    expect(started.calls).toHaveLength(calls);
  });

  it('ends the group outright after the grace, and ends the run as the tool exits, though a process it started holds its output', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const { child, ended } = runWith(() => {}, stop.signal);
    await vi.advanceTimersByTimeAsync(0);
    stop.abort('timedOut');
    expect(signals).toEqual([[-PID, 'SIGTERM']]);
    await vi.advanceTimersByTimeAsync(KILL_GRACE_MS);
    expect(signals).toEqual([
      [-PID, 'SIGTERM'],
      [-PID, 'SIGKILL'],
    ]);
    child.emit('exit', null, 'SIGKILL');
    expect(await ended).toEqual({ exitCode: EXIT.failed, endedBy: 'timedOut' });
    expect(child.stdout.destroyed).toBe(true);
    expect(child.stderr.destroyed).toBe(true);
  });

  it('ends the whole group outright at once as the caller quits, and leaves no timer', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const { child, ended } = runWith(() => {}, stop.signal);
    await vi.advanceTimersByTimeAsync(0);
    quit.abort();
    stop.abort('stopped');
    expect(signals).toEqual([[-PID, 'SIGKILL']]);
    expect(vi.getTimerCount()).toBe(0);
    child.emit('exit', null, 'SIGKILL');
    expect(await ended).toEqual({ exitCode: EXIT.failed, endedBy: 'stopped' });
    expect(child.stdout.destroyed).toBe(true);
  });

  it('ends the whole group outright at once as the caller quits in the grace of a Stop, and leaves no timer', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const { child, ended } = runWith(() => {}, stop.signal);
    await vi.advanceTimersByTimeAsync(0);
    stop.abort('timedOut');
    expect(signals).toEqual([[-PID, 'SIGTERM']]);
    quit.abort();
    expect(signals).toEqual([
      [-PID, 'SIGTERM'],
      [-PID, 'SIGKILL'],
    ]);
    expect(vi.getTimerCount()).toBe(0);
    child.emit('exit', null, 'SIGKILL');
    expect(await ended).toEqual({ exitCode: EXIT.failed, endedBy: 'timedOut' });
  });

  it('sends no second SIGKILL as the caller quits after the grace', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const { child, ended } = runWith(() => {}, stop.signal);
    await vi.advanceTimersByTimeAsync(0);
    stop.abort('stopped');
    await vi.advanceTimersByTimeAsync(KILL_GRACE_MS);
    quit.abort();
    child.emit('exit', null, 'SIGKILL');
    await ended;
    expect(signals).toEqual([
      [-PID, 'SIGTERM'],
      [-PID, 'SIGKILL'],
    ]);
  });

  it('ends the run at the SIGKILL when the tool exited in the grace but its output stays open', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const { child, ended } = runWith(() => {}, stop.signal);
    await vi.advanceTimersByTimeAsync(0);
    stop.abort('stopped');
    child.emit('exit', 0, null);
    await vi.advanceTimersByTimeAsync(KILL_GRACE_MS);
    expect(await ended).toEqual({ exitCode: EXIT.failed, endedBy: 'stopped' });
    expect(child.stdout.destroyed).toBe(true);
  });

  it('needs no signal for a group that has ended, and says why when it cannot signal one', async () => {
    vi.useFakeTimers();
    const gone = Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
    const denied = Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
    kill
      .mockImplementationOnce(() => {
        throw gone;
      })
      .mockImplementationOnce(() => {
        throw denied;
      });
    const stop = new AbortController();
    const { child, kept, ended } = runWith(() => {}, stop.signal);
    await vi.advanceTimersByTimeAsync(0);
    stop.abort('stopped');
    await vi.advanceTimersByTimeAsync(KILL_GRACE_MS);
    child.emit('exit', null, null);
    await ended;
    expect(kept.err).toBe(
      `${TOOL_WORDS.unstopped({ program: '/bin/tool', reason: 'kill EPERM' })}\n`,
    );
  });

  it('starts no tool detached on Windows, and ends its tree with taskkill', async () => {
    vi.useFakeTimers();
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const stop = new AbortController();
      const { child, kept, ended } = runWith(() => {}, stop.signal);
      await vi.advanceTimersByTimeAsync(0);
      expect(started.calls.at(-1)![2]).toMatchObject({ detached: false });
      stop.abort('stopped');
      const [program, args] = started.calls.at(-1)!;
      expect([program, args]).toEqual([TASKKILL, ['/pid', String(PID), '/T', '/F']]);
      expect(signals).toEqual([]);
      started.others.at(-1)!.emit('error', new Error('spawn taskkill ENOENT'));
      child.emit('close', 1, null);
      expect(await ended).toEqual({ exitCode: EXIT.failed, endedBy: 'stopped' });
      expect(kept.err).toBe(
        `${TOOL_WORDS.unstopped({ program: '/bin/tool', reason: 'spawn taskkill ENOENT' })}\n`,
      );
    } finally {
      Object.defineProperty(process, 'platform', platform);
    }
  });

  it('gives a tool its input on stdin, and minds no tool that closes it first', async () => {
    const child = new FakeChild();
    let read = '';
    started.children.push({
      child,
      does: async () => {
        child.stdin.setEncoding('utf8').on('data', (text: string) => (read += text));
        await once(child.stdin, 'end');
        child.stdin.emit('error', new Error('write EPIPE'));
        child.closeAfterOutput(0);
      },
    });
    const place = { folder: memory.folder(), environment: {} };
    const { kept, output } = heard();
    const call = { program: '/bin/tool', args: [], place, input: '{"version":1}' };
    expect(await tools.run(call, GOING, output)).toEqual({ exitCode: 0 });
    expect(started.calls.at(-1)![2]).toMatchObject({ stdio: ['pipe', 'pipe', 'pipe'] });
    expect(read).toBe('{"version":1}');
    expect(kept.err).toBe('');
  });
});

describe('reasonOf', () => {
  it("gives an error's own words, or what was thrown", () => {
    expect([reasonOf(new Error('No.')), reasonOf('gone')]).toEqual(['No.', 'gone']);
  });
});
