/**
 * A person's yes to the tools of a compile graph, for a caller that asks before it runs them. A
 * cloned `.grimspec` can hold a graph with tools of its own, so no tool runs before the yes. The
 * yes holds until a tool changes: its settings that say how it runs, its stage, or the content of a
 * file in the project that it runs (see: `projectFiles`). It holds only for the folders that it was
 * given for: the one that the tool runs in, and for an ingest, the one that the ingest reads. The
 * tools of the compile and those of the ingest each have a question of their own. The question comes
 * before the first tool, from the runs that the graph plans. Right before each run starts, the gate
 * looks at the run as the system gets it, and asks again where the yes does not cover it. The caller
 * keeps the yes, outside the project, as hashes. A run can take the tools of the last commit, on copies.
 * Their yes stands beside the yes to the tools of now, and each covers a run of the other kind too.
 */
import { forNode } from '../compile/compile-graph-error.ts';
import { outputName } from '../graph/post-arguments.ts';
import { projectsOutside, yesToProject } from './made-outside.ts';
import type { ProjectToAllow } from './made-outside.ts';
import { refuseLinkedScripts } from './named-scripts.ts';
import { COMPILE_TOOLS, jsonHash, settingsHash, toolsAt, TYPES } from './own-tools.ts';
import type { OwnTool } from './own-tools.ts';
import { plannedRuns } from './planned-runs.ts';
import { isIn, realPath } from './real-paths.ts';
import { ProjectFiles } from './project-files.ts';
import type { LookedAt, NamedFile } from './tool-files.ts';
import type {
  AllowedPlace,
  NodeToAllow,
  Refused,
  ToolGate,
  ToolGateInput,
  ToolToAllow,
} from './tool-gate.ts';
import { atLastCommit, versionsOf } from './tool-yes.ts';
import type { ToolsYes, ToolVersion, ToolYes } from './tool-yes.ts';
import type { ChainTools } from './tools.ts';

/** The exit code of a node whose tool the person did not allow. */
const NOT_ALLOWED = 1;

/**
 * Some files with the same real path as one, which is a first file where any of them is. The hash is
 * that of the one before the others, which is the file of the run that is to start.
 */
function joined(files: readonly NamedFile[]): NamedFile[] {
  const byPath = new Map<string, NamedFile>();
  for (const file of files) {
    const before = byPath.get(file.real);
    byPath.set(file.real, { ...(before ?? file), first: file.first || before?.first === true });
  }
  return [...byPath.values()];
}

/** The files as a yes keeps them. */
const kept = (files: readonly NamedFile[]) =>
  Object.fromEntries(files.map(({ real, hash }) => [real, hash]));

/** What a gate keeps of its caller, and its look at the project's files. */
class Gate {
  private readonly input: ToolGateInput;
  private readonly files: ProjectFiles;
  /** The places of the compile, whose names in an argument name no script. */
  private readonly known: string[];
  /** The tools that the question lists. */
  private readonly tools: OwnTool[];
  /** The files that this compile saved, as it saved them. */
  private compiled: ToolsYes['compiled'] = {};
  /** Which version of the tools the run takes. */
  private readonly runs: ToolVersion;

  constructor(input: ToolGateInput) {
    const { place, roots, runsCommitted, committed } = input;
    this.input = input;
    this.runs = runsCommitted === true ? 'committed' : 'now';
    const types = input.scripts === true ? COMPILE_TOOLS : TYPES[input.around];
    this.tools = toolsAt(input.graph, types);
    this.files = new ProjectFiles({
      ...input,
      project: place.project,
      copiesFrom: runsCommitted === true ? committed : undefined,
    });
    this.known = [outputName(place.savedAs), place.outputFolder, place.project, ...roots].toSorted(
      (a, b) => b.length - a.length,
    );
  }

  /** The files that a yes keeps as saved. A run on copies that gives its files to no folder saves none. */
  private saved(): ToolsYes['compiled'] {
    const output = this.input.copy?.()?.output;
    return output !== undefined && output.goesTo === undefined ? {} : this.compiled;
  }

  /**
   * The files of a node that need a yes. What the compile saved, and what the node's own tool wrote,
   * needs none while it is as they left it, unless an interpreter runs it.
   */
  private needing(id: string, found: readonly NamedFile[]): NamedFile[] {
    const yes = this.input.yes();
    const saved = { ...yes?.compiled, ...this.compiled };
    const versions = versionsOf(yes, id, this.runs);
    return found.filter(
      ({ real, hash, first }) =>
        first || (saved[real] !== hash && !versions.some(({ wrote }) => wrote[real] === hash)),
    );
  }

  /** Where a tool runs now, once links are followed. */
  private async placeOf({
    type,
    settings,
  }: Omit<OwnTool, 'id'>): Promise<AllowedPlace | undefined> {
    const { around, place, preview, fileSystem } = this.input;
    const previewed = type === 'post' ? preview?.folder : undefined;
    const at = settings.folder ?? (preview === undefined ? place.outputFolder : previewed);
    if (at === undefined) {
      return undefined;
    }
    const folder = await realPath(fileSystem, at);
    const read = around === 'ingest' ? [await realPath(fileSystem, place.outputFolder)] : [];
    return { folder, hash: await jsonHash([folder, ...read]) };
  }

  /** The version of a node's tool that the yes covers, if it covers one with these settings and files. */
  private async covering(
    id: string,
    now: { settings: string; place: AllowedPlace | undefined },
    needed: readonly NamedFile[],
  ): Promise<ToolYes | undefined> {
    for (const version of versionsOf(this.input.yes(), id, this.runs)) {
      // eslint-disable-next-line no-await-in-loop -- the version of the run comes first
      if (await this.covers(version, now, needed)) {
        return version;
      }
    }
    return undefined;
  }

  /** Whether a yes covers a node's tool: its settings, its place, and each file, none gone or new. */
  private async covers(
    before: ToolYes,
    { settings, place }: { settings: string; place: AllowedPlace | undefined },
    needed: readonly NamedFile[],
  ): Promise<boolean> {
    if (
      before.settings !== settings ||
      (place !== undefined && !before.places.includes(place.hash)) ||
      needed.some(({ real, hash }) => before.files[real] !== hash)
    ) {
      return false;
    }
    const still = await Promise.all(
      Object.keys(before.files).map((real) => this.files.isStill(real)),
    );
    return still.every(Boolean);
  }

  /** Each tool of the graph that is on, as it is now, with the files of a run that is to start. */
  private async toolsNow(starting?: {
    id: string;
    found: readonly NamedFile[];
  }): Promise<ToolToAllow[]> {
    const look = await this.files.look();
    const tools: ToolToAllow[] = [];
    for (const tool of this.tools) {
      const found = starting?.id === tool.id ? [...starting.found] : [];
      // One look goes through the files in order, and reads each once.
      /* eslint-disable no-await-in-loop */
      await forNode(tool.id, async () => {
        for (const run of await plannedRuns(tool.settings, this.input)) {
          found.push(...(await look.namedBy(run, this.known)));
        }
      });
      const files = this.needing(tool.id, joined(found));
      const hash = await settingsHash(tool);
      const place = await this.placeOf(tool);
      const allowed =
        (await this.covering(tool.id, { settings: hash, place }, files)) !== undefined;
      /* eslint-enable no-await-in-loop */
      tools.push({ ...tool, files, hash, place, allowed });
    }
    return tools;
  }

  /**
   * A tool as a new yes keeps it, with each other place that a yes covers, and the files that it ran
   * there and that are still there.
   */
  private async yesTo({ id, hash, place, files }: ToolToAllow): Promise<[string, ToolYes]> {
    const versions = versionsOf(this.input.yes(), id, this.runs);
    const same = versions.find(({ settings }) => settings === hash) ?? {
      places: [],
      files: {},
      wrote: {},
    };
    const others = Object.entries(same.files);
    const still = await Promise.all(others.map(([real]) => this.files.isStill(real)));
    const elsewhere = Object.fromEntries(others.filter((_, at) => still[at]));
    const places = new Set([...same.places, ...(place === undefined ? [] : [place.hash])]);
    return [
      id,
      {
        around: this.input.around,
        settings: hash,
        places: [...places],
        files: { ...elsewhere, ...kept(files) },
        wrote: same.wrote,
      },
    ];
  }

  /** Keeps these versions of the tools as those that the run takes. */
  private keepVersions(said: readonly [string, ToolYes][], compiled = {}): void {
    const { yes, keep } = this.input;
    const before = yes();
    const tools = said.map(([id, version]) => [id, { ...before?.tools[id], [this.runs]: version }]);
    keep({
      tools: { ...before?.tools, ...Object.fromEntries(tools) },
      compiled: { ...before?.compiled, ...compiled },
    });
  }

  /** Each Make Project node that writes outside the project's own folders, as it is now. */
  private projectsNow(): Promise<ProjectToAllow[]> {
    return projectsOutside(this.input.graph, this.input, this.input.yes());
  }

  /** Each node that the question lists, as it is now, with the files of a run that is to start. */
  private async nodesNow(starting?: Parameters<Gate['toolsNow']>[0]): Promise<NodeToAllow[]> {
    const tools = await this.toolsNow(starting);
    return this.input.projects === true ? [...tools, ...(await this.projectsNow())] : tools;
  }

  /** Asks about these nodes, and keeps a yes. */
  private async asked(nodes: readonly NodeToAllow[]): Promise<boolean> {
    const { around, yes, ask } = this.input;
    const again = Object.keys(yes()?.tools ?? {}).some((id) =>
      versionsOf(yes(), id, this.runs).some((version) => version.around === around),
    );
    if (!(await ask(nodes, again))) {
      return false;
    }
    const said = nodes.map((node) =>
      node.type === 'make-project' ? yesToProject(node, yes()) : this.yesTo(node),
    );
    this.keepVersions(await Promise.all(said), this.saved());
    return true;
  }

  /** Drops the yes to a version that neither the last commit nor the project's last run has. */
  private async toLastCommit(): Promise<void> {
    const { committed, grimspec, yes, keep, place, copy } = this.input;
    const before = yes();
    if (before === undefined) {
      return;
    }
    const onDisk = (real: string) => this.files.hashNow(real);
    const output = place.written.length === 0 ? copy?.()?.output : undefined;
    const folder = output && (await realPath(this.input.fileSystem, output.goesTo ?? output.real));
    const isToCome = (real: string) => folder !== undefined && isIn(folder, real);
    const now = await atLastCommit(before, { committed, grimspec, onDisk, isToCome });
    if (JSON.stringify(now) !== JSON.stringify(before)) {
      keep(now);
    }
  }

  /**
   * Whether the planned runs of these nodes may go on. After a yes, it looks again.
   *
   * @throws CompileGraphError Where a node takes the formats' scripts, and one of them is a link.
   */
  async allowed(ids: readonly string[]): Promise<boolean> {
    const { grimspec, fileSystem, place, yes, keep } = this.input;
    await refuseLinkedScripts(this.tools, grimspec, fileSystem);
    await this.toLastCommit();
    this.compiled = await this.files.hashesOf(place.written);
    const mayRun = ({ id, allowed }: NodeToAllow) => allowed || !ids.includes(id);
    let nodes = await this.nodesNow();
    while (!nodes.every(mayRun)) {
      // Each question waits for the answer to the one before.
      /* eslint-disable no-await-in-loop */
      if (!(await this.asked(nodes))) {
        return false;
      }
      nodes = await this.nodesNow();
      /* eslint-enable no-await-in-loop */
    }
    const now = yes();
    if (now !== undefined && place.written.length > 0) {
      keep({ ...now, compiled: { ...now.compiled, ...this.saved() } });
    }
    return true;
  }

  /** The files of one run as they are when it may start, or none for a no. */
  async starting(id: string, run: LookedAt): Promise<NamedFile[] | undefined> {
    const tool = this.tools.find((each) => each.id === id)!;
    const settings = await settingsHash(tool);
    for (;;) {
      // Each look sees the files after the answer before it.
      /* eslint-disable no-await-in-loop */
      const found = await (await this.files.look()).namedBy(run, this.known);
      const place = await this.placeOf(tool);
      const version = await this.covering(id, { settings, place }, this.needing(id, found));
      if (version !== undefined) {
        this.keepVersions([[id, version]]);
        return found;
      }
      if (!(await this.asked(await this.nodesNow({ id, found })))) {
        return undefined;
      }
      /* eslint-enable no-await-in-loop */
    }
  }

  /**
   * Whether a Make Project node may make its project now. One inside the project's own folders needs no
   * yes.
   *
   * @param mayAsk - The person gave no no in this chain.
   */
  async making(id: string, mayAsk: boolean): Promise<boolean> {
    for (;;) {
      // Each look sees the places after the answer before it.
      /* eslint-disable no-await-in-loop */
      const node = (await this.projectsNow()).find((each) => each.id === id);
      if (node === undefined || node.allowed) {
        return true;
      }
      if (!mayAsk || !(await this.asked(await this.nodesNow()))) {
        return false;
      }
      /* eslint-enable no-await-in-loop */
    }
  }

  /** Keeps each file that a run of a node's tool wrote, so that the file asks nothing by itself. */
  async ended(id: string, run: LookedAt, before: readonly NamedFile[]): Promise<void> {
    const held = kept(before);
    const after = await (await this.files.look()).namedBy(run, this.known);
    const written = after.filter(({ real, hash, first }) => !first && held[real] !== hash);
    if (written.length === 0) {
      return;
    }
    // A run starts only with a yes.
    const now = this.input.yes()!;
    const { files, ...tool } = now.tools[id]![this.runs]!;
    const paths = new Set(written.map(({ real }) => real));
    const rest = Object.entries(files).filter(([real]) => !paths.has(real));
    const wrote = { ...tool.wrote, ...kept(written) };
    this.keepVersions([[id, { ...tool, files: Object.fromEntries(rest), wrote }]]);
  }
}

/** The tools of a chain, where the gate looks at each run right before it starts. */
function guardedBy<Tools extends ChainTools>(
  gate: Gate,
  tools: Tools,
  refused: (given: Refused) => string,
): Tools {
  let id = '';
  let no = false;
  const { makeProject } = tools;
  return {
    ...tools,
    ...(makeProject && {
      async makeProject(...given: Parameters<typeof makeProject>) {
        if (!(await gate.making(id, !no))) {
          no = true;
          throw new Error(refused({ program: given[0].project, isProject: true }));
        }
        return await makeProject(...given);
      },
    }),
    output(node: string) {
      id = node;
      return tools.output(node);
    },
    async run(...given: Parameters<ChainTools['run']>) {
      const [run, , printed] = given;
      const found = no ? undefined : await gate.starting(id, run);
      if (found === undefined) {
        no = true;
        printed.err(`${refused({ program: run.program })}\n`);
        return { exitCode: NOT_ALLOWED };
      }
      const end = await tools.run(...given);
      await gate.ended(id, run, found);
      return end;
    },
  };
}

/**
 * What asks a person before the tools of a compile graph run. It asks once for all of them, and
 * again once one that is to run changed.
 *
 * @param input - The graph, its project, and how to ask and to keep the yes.
 */
export function toolGate(input: ToolGateInput): ToolGate {
  const gate = new Gate(input);
  return {
    allowed: (ids) => gate.allowed(ids),
    guarded: (tools, refused) => guardedBy(gate, tools, refused),
  };
}
