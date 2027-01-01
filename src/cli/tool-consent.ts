/**
 * The person's yes before a command runs the tools that a project carries. The command asks where a set
 * of tools is new or changed. This computer keeps the yes in the file that GrimSpec keeps it in, so a yes
 * in one counts in the other. `--allow-tools` lets the tools run once, and keeps nothing.
 */
import * as os from 'node:os';
import { askedYes } from '@magicians/command-line/questions';
import { disk } from '@magicians/filesystem/disk';
import type { ArgsDef } from 'citty';
import { listFormats, openProject } from 'scriv-tools';
import { z } from 'zod';
import { allowedToolsFile, readAllowed, writeAllowed } from './kept-yes.ts';
import { letThem, toolsAsked } from './tool-question.ts';
import { allowedIn, withAllowed } from '../run/allowed-tools.ts';
import { aroundProject } from '../run/around-project.ts';
import { committedReader } from '../run/committed-file.ts';
import { COMPILE_TOOLS, toolsAt } from '../run/own-tools.ts';
import type { OwnToolType } from '../run/own-tools.ts';
import type { SavedCompile } from '../run/run-chain.ts';
import { runEnded } from '../run/run-places.ts';
import { projectNodeIds } from '../run/made-outside.ts';
import { toolGate } from '../run/tool-trust.ts';
import type { NodeToAllow, Refused, ToolGate, ToolGateInput } from '../run/tool-gate.ts';
import type { ToolsYes } from '../run/tool-yes.ts';
import { reasonOf } from '../run/tools.ts';
import type { ChainTools, ToolRunner } from '../run/tools.ts';

/** The option that lets the tools of a project run with no question. */
export const allowToolsArgs = {
  'allow-tools': {
    type: 'boolean',
    description:
      'Let the tools of the project run, and let its Make Project nodes write outside its folder, for this one command. The command asks nothing and keeps no yes. Use the option in a script, for a project that you trust. --yes does not let them run.',
  },
} as const satisfies ArgsDef;

/** The input of the option in {@link allowToolsArgs}. */
export const allowToolsInput = { 'allow-tools': z.boolean().optional() };

/** What a command line says of the question. */
export interface ToolAnswer {
  'allow-tools'?: boolean | undefined;
  'no-input'?: boolean | undefined;
  json?: boolean | undefined;
}

/** A run of tools, as the question needs it. */
export interface AskedRun extends Pick<ToolGateInput, 'graph' | 'around' | 'copy'> {
  /** The path of the project's `.scriv`. */
  scriv: string;
  /** The path of its `.grimspec`. */
  grimspec: string;
  /** Where the run saves, and what it wrote so far. For an ingest, the folder that it reads. */
  saved: Omit<SavedCompile, 'project' | 'grimspec'>;
  /** The tools run on copies, in a folder for this run only. */
  isOnCopies: boolean;
  /** The run takes the tools of the last commit. */
  isCommitted: boolean;
  /** Something may have changed already, such as by a tool that ran before. */
  hasChanged: boolean;
}

/** Why nobody can answer the question, or none where a person can. */
function cannotAsk(args: ToolAnswer): string | undefined {
  if (args['no-input'] === true) {
    return '--no-input turns off the question about the tools of the project';
  }
  if (args.json === true) {
    return '--json turns off the question about the tools of the project';
  }
  return process.stdin.isTTY && process.stderr.isTTY
    ? undefined
    : 'there is no terminal for the question about the tools of the project';
}

/** What a command says of a tool or a project that changed after the yes, and so did not run. */
const refused = ({ program, isProject }: Refused) =>
  `The command did not ${isProject ? 'make' : 'run'} ${program}, because it changed and has no yes. Run the command again and answer yes, or give --allow-tools.`;

/** The name of each compile format of a project, by its ID, where a tool runs a format's script. */
async function formatNames(
  scriv: string,
  nodes: readonly NodeToAllow[],
): Promise<ReadonlyMap<string, string>> {
  const files = nodes.flatMap((node) => (node.type === 'make-project' ? [] : node.files));
  if (!files.some(({ ofFormat }) => ofFormat)) {
    return new Map();
  }
  const formats = await listFormats(await openProject(scriv, disk));
  return new Map(formats.map(({ id, name }) => [id, name]));
}

/** The yes of one command to the tools of its project, over all its runs. */
export class ToolConsent {
  private readonly args: ToolAnswer;
  private readonly warn: (line: string) => void;
  private readonly file: string;
  /** The yes, once the command read it, and as the file holds it. */
  private yes: ToolsYes | undefined;
  private kept: ToolsYes | undefined;
  private isRead = false;
  /** Why the tools may not run, once the command got no yes. It then asks no more. */
  private no: { why: string; wayOn: string } | undefined;

  /**
   * @param args - The command's input.
   * @param warn - Takes a line that the person should know.
   */
  constructor(args: ToolAnswer, warn: (line: string) => void) {
    this.args = args;
    this.warn = warn;
    this.file = allowedToolsFile();
  }

  /** Reads the yes that this computer keeps. `--allow-tools` reads none, and keeps none. */
  private async read(key: string): Promise<void> {
    if (this.isRead || this.args['allow-tools'] === true) {
      return;
    }
    this.isRead = true;
    try {
      this.kept = allowedIn(await readAllowed(this.file)).get(key);
      this.yes = this.kept;
    } catch (failed) {
      this.warn(
        `The command could not read the tools that you allowed, so it asks again: ${this.file}: ${reasonOf(failed)}`,
      );
    }
  }

  /** Keeps the yes on this computer, beside those that another program kept since. */
  private async save(key: string): Promise<void> {
    if (this.yes === undefined || this.yes === this.kept || this.args['allow-tools'] === true) {
      return;
    }
    this.kept = this.yes;
    try {
      // A file that does not read holds no yes, and the command said so.
      // aislop-ignore-next-line ai-slop/hidden-fallback -- the read before this one told why
      const held = await readAllowed(this.file).catch(() => undefined);
      await writeAllowed(this.file, withAllowed(held, key, this.yes));
    } catch (failed) {
      this.warn(
        `The command could not keep your yes to the tools, so it asks again next time: ${reasonOf(failed)}`,
      );
    }
  }

  /** Asks the person about the tools, or says why nobody can answer. */
  private async ask(
    { scriv, grimspec, around }: AskedRun,
    nodes: readonly NodeToAllow[],
    again: boolean,
  ): Promise<boolean> {
    if (this.args['allow-tools'] === true) {
      return true;
    }
    if (this.no !== undefined) {
      return false;
    }
    const formats = await formatNames(scriv, nodes);
    const text = toolsAsked({ grimspec, around, nodes, again, formats });
    const why = cannotAsk(this.args);
    if (why !== undefined) {
      const wayOn = `To go ahead, run the command again in a terminal and answer its question, or give --allow-tools to let them run this once.\n${text}`;
      this.no = { why, wayOn };
      return false;
    }
    process.stderr.write(`${text}\n`);
    if (await askedYes(`${letThem(nodes)} [y/N] `)) {
      return true;
    }
    const wayOn = 'To go ahead, run the command again and answer yes, or give --allow-tools.';
    this.no = { why: 'you did not let the tools of the project run', wayOn };
    return false;
  }

  /** The gate of a run, with the key that its yes goes by. */
  private async gateOf(
    asked: AskedRun,
    tools: ToolRunner,
  ): Promise<{ gate: ToolGate; key: string }> {
    const { graph, around, scriv, grimspec, saved, copy, isOnCopies, isCommitted } = asked;
    const key = await disk.realpath(grimspec);
    await this.read(key);
    const { roots, tracked } = await aroundProject({ scriv, grimspec }, disk);
    const gate = toolGate({
      graph,
      around,
      scripts: around === 'compile',
      projects: around === 'compile' && !isOnCopies,
      place: { ...saved, project: scriv },
      roots,
      grimspec,
      ...(copy && { copy }),
      preview: isOnCopies ? { folder: undefined } : undefined,
      tracked,
      fileSystem: disk,
      home: os.homedir(),
      committed: committedReader(disk),
      runsCommitted: isCommitted,
      list: async () => (await tools.list(saved.outputFolder)).files,
      yes: () => this.yes,
      keep: (yes) => void (this.yes = yes),
      ask: (found, again) => this.ask(asked, found, again),
    });
    return { gate, key };
  }

  /**
   * Goes on once the person lets the tools of these times run, and the Make Project nodes after the
   * compile. It asks about all the nodes of the compile, or of the ingest, at once.
   *
   * @throws CompileGraphError With no yes.
   */
  async allow(
    asked: AskedRun,
    tools: ToolRunner,
    types: readonly OwnToolType[] = COMPILE_TOOLS,
  ): Promise<void> {
    const makes = !asked.isOnCopies && types.includes('post');
    const ids = [
      ...toolsAt(asked.graph, types).map(({ id }) => id),
      ...(makes ? projectNodeIds(asked.graph) : []),
    ];
    if (ids.length === 0) {
      return;
    }
    const { gate, key } = await this.gateOf(asked, tools);
    const isAllowed = await gate.allowed(ids);
    await this.save(key);
    if (!isAllowed) {
      const { why, wayOn } = this.no!;
      throw runEnded(asked.hasChanged, why, ` ${wayOn}`);
    }
  }

  /** The tools of a chain, where each run is looked at again right before it starts. */
  async guarded(asked: AskedRun, tools: ChainTools): Promise<ChainTools> {
    const { gate, key } = await this.gateOf(asked, tools);
    const guarded = gate.guarded(tools, refused);
    const { makeProject } = guarded;
    /** Keeps a yes that the person gave right before the run, however the run ends. */
    const saved =
      <Given extends unknown[], End>(run: (...given: Given) => Promise<End>) =>
      async (...given: Given): Promise<End> => {
        try {
          return await run(...given);
        } finally {
          await this.save(key);
        }
      };
    return {
      ...guarded,
      run: saved((...call: Parameters<ChainTools['run']>) => guarded.run(...call)),
      ...(makeProject && { makeProject: saved(makeProject) }),
    };
  }
}
