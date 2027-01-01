/** A person's stop of a command whose tools run, each in a process group of its own. */
import { machineTools } from '../run/machine-tools.ts';
import { TOOL_WORDS } from '../run/tools.ts';
import type { ToolRunner } from '../run/tools.ts';

/** The signals that end a command, which its tools would outlive. */
const ENDS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** The stop of one command. */
export interface PersonStop {
  /** Gives the tool under way its time to end, on the first signal. */
  stop: AbortSignal;
  /** Ends the tool under way at once, on the second. */
  quit: AbortSignal;
  /**
   * Starts to take the signals. After the first signal, once no tool runs, it leaves them to the
   * system again, so the next one ends the command at once.
   */
  listen(): void;
  /** Waits for the run of a tool, which a second signal ends at once. */
  during<Result>(run: () => Promise<Result>): Promise<Result>;
  /** Leaves the signals to the system again. */
  leave(): void;
}

/** The stop of one command, which takes no signal before `listen`. */
export function personStop(): PersonStop {
  const ending = new AbortController();
  const quitting = new AbortController();
  let toolRuns = false;
  const leave = () => ENDS.forEach((signal) => process.off(signal, stop));
  function leaveOnceStopped(): void {
    if (ending.signal.aborted && !toolRuns) {
      leave();
    }
  }
  function stop(): void {
    (ending.signal.aborted ? quitting : ending).abort('stopped');
    leaveOnceStopped();
  }
  return {
    stop: ending.signal,
    quit: quitting.signal,
    listen: () => ENDS.forEach((signal) => process.on(signal, stop)),
    leave,
    async during(run) {
      toolRuns = true;
      try {
        return await run();
      } finally {
        toolRuns = false;
        leaveOnceStopped();
      }
    },
  };
}

/** The tools of the computer, which a person's second signal ends at once. */
export function personTools(person: PersonStop): ToolRunner {
  const tools = machineTools({ words: TOOL_WORDS, quit: person.quit });
  return { ...tools, run: (...call) => person.during(() => tools.run(...call)) };
}
