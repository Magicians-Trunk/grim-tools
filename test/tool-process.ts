/** The tools of a test, in the place of real processes. */
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

/** The process ID of each tool. */
export const PID = 4242;

/**
 * What a tool does with its arguments and its input: what it prints, and its exit code if not 0. One
 * that gives nothing runs on until the test closes its process.
 */
export type Tool = (
  args: string[],
  input: string,
  process: ToolProcess,
) => { out?: string; err?: string; exit?: number } | void;

/** The tools by their full paths, which each test gives. No test starts a process. */
export const tools: { held: Record<string, Tool>; ran: string[] } = { held: {}, ran: [] };

/** Where a tool runs, as the caller of `spawn` says it. */
interface ToolOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
}

/** A child process that runs a tool of the test once it has its whole input, and then closes. */
export class ToolProcess extends EventEmitter {
  readonly pid = PID;
  /** The folder that the tool runs in. */
  readonly cwd: string;
  /** The environment that it gets. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();

  constructor(tool: Tool, args: string[], { cwd = '', env = {} }: ToolOptions) {
    super();
    this.cwd = cwd;
    this.env = env;
    let input = '';
    this.stdin.setEncoding('utf8').on('data', (text: string) => (input += text));
    this.stdin.once('end', () => {
      const ended = tool(args, input, this);
      if (ended !== undefined) {
        this.closeWith(ended.out ?? '', ended.err ?? '', ended.exit ?? 0);
      }
    });
  }

  /** Prints, and closes once each stream has given all of it. */
  closeWith(out: string, err: string, exit: number) {
    let open = 2;
    for (const [stream, text] of [
      [this.stdout, out],
      [this.stderr, err],
    ] as const) {
      stream.once('end', () => {
        open -= 1;
        if (open === 0) {
          this.emit('close', exit, null);
        }
      });
      stream.end(text);
    }
  }
}

/** `node:child_process`, whose processes are the tools of the test. */
export const childProcess = {
  spawn: (
    program: string,
    args: string[],
    options: ToolOptions & { stdio: [string, string, string] },
  ) => {
    tools.ran.push(program);
    const started = new ToolProcess(tools.held[program]!, args, options);
    // The null device gives a tool the end of its input at once.
    if (options.stdio[0] === 'ignore') {
      started.stdin.end();
    }
    return started;
  },
  // macOS gives the machine's name to a new project through scutil.
  execFile: (
    _program: string,
    _args: string[],
    _options: object,
    answer: (failed: null, written: string) => void,
  ) => answer(null, 'test-machine\n'),
};

/** Takes the tools of a test away. */
export function noTools(): void {
  tools.held = {};
  tools.ran = [];
}
