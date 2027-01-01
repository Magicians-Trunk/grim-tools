/**
 * The copies of the files of the real output folder that the nodes of a run name, such as a formatter's
 * config. A run on copies gives each tool the copy, so the real file stays as it was. A copy has the
 * same place in the run's output folder, so a relative path leads to it as the node writes it.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { isThere } from 'scriv-tools';
import { CompileGraphError } from '../compile/compile-graph-error.ts';
import { outputName } from '../graph/post-arguments.ts';
import { scriptsIn } from '../grimspec/kept-scripts.ts';
import { readNode } from './node-names.ts';
import type { NodeNames } from './node-names.ts';
import { COPY_LIMIT, COPY_LIMIT_MB, megabytes } from './output-files.ts';
import type { CommittedReader, OutputFile, RealPlaces } from './output-files.ts';
import { RealFiles } from './real-files.ts';
import { realPath } from './real-paths.ts';
import type { GuardedPlaces } from './real-paths.ts';
import { writeInto } from './run-folder.ts';
import { shownText } from './tool-lines.ts';
import type { ToolNode } from './tool-nodes.ts';

/** The places of a run, and what reads the files. */
export interface CopiesInput {
  places: Required<GuardedPlaces>;
  fileSystem: FileCalls;
  /** Reads a file as the last commit has it, for a run on the project as git last committed it. */
  committed?: CommittedReader | undefined;
}

/** A file as a line names it, with where a link leads, and which version it is. */
function shownFile({ real, leadsTo, committed }: OutputFile): string {
  const notes = [
    ...(leadsTo === undefined ? [] : [`a link to ${shownText(leadsTo)}`]),
    ...(committed === 'changed' ? ['from the last commit, which differs from the disk'] : []),
    ...(committed === 'gone' ? ['from the last commit, since the disk has none'] : []),
  ];
  return `${shownText(real)}${notes.length === 0 ? '' : ` (${notes.join(', ')})`}`;
}

/** The copies of a run. It makes those of a node right before its tool runs. */
export class FileCopies {
  /** The nodes, with each full path to a copied file led to its copy. */
  readonly nodes: ToolNode[];
  /** The real files that the tools can change. */
  readonly realFiles: RealFiles;
  private readonly names: ReadonlyMap<string, NodeNames>;
  private readonly output: string;
  private readonly fileSystem: FileCalls;
  /** What the disk said of each copy once it was made, by its path in the output folder. */
  private readonly made = new Map<string, string>();

  constructor(names: readonly NodeNames[], output: string, fileSystem: FileCalls) {
    this.nodes = names.map(({ node }) => node);
    this.names = new Map(names.map((each) => [each.node.id, each]));
    const namedBy = new Map<string, string[]>();
    for (const { node, watched } of names) {
      watched.forEach((file) => namedBy.set(file, [...(namedBy.get(file) ?? []), node.id]));
    }
    this.realFiles = new RealFiles(fileSystem, namedBy);
    this.output = output;
    this.fileSystem = fileSystem;
  }

  /** What tells a copy that a tool wrote again, even with the same content. */
  private async stateOf(inside: string): Promise<string> {
    const stats = await this.fileSystem.stat(path.join(this.output, inside));
    return [stats.ino, stats.size, stats.mtimeMs, stats.ctimeMs].join(' ');
  }

  /**
   * Makes the copies for a node, but for a file that the compile or a tool made there before.
   *
   * @returns A line for each thing that a person should know of them.
   * @throws CompileGraphError Where they are over the limit, and the node can't run without them.
   */
  async make(id: string): Promise<string[]> {
    const { files, folders, isNeeded, lines } = this.names.get(id)!;
    const left: string[] = [];
    const copied: OutputFile[] = [];
    let size = 0;
    for (const folder of folders) {
      await this.fileSystem.mkdir(path.join(this.output, folder), { recursive: true });
    }
    for (const file of files) {
      const to = path.join(this.output, file.inside);
      if (this.made.has(file.inside)) {
        copied.push(file);
      } else if (!(await isThere(this.fileSystem, to))) {
        if (file.bytes === undefined || size + file.size > COPY_LIMIT) {
          const large = `${shownText(file.real)}, which holds ${megabytes(file.size)}. The copies of one node hold at most ${COPY_LIMIT_MB} MB.`;
          if (isNeeded) {
            throw new CompileGraphError(`"${id}" needs a copy of ${large}`);
          }
          left.push(`"${id}" gets no copy of ${large}`);
        } else {
          size += file.size;
          await writeInto(this.fileSystem, to, file.bytes, file.mode);
          this.made.set(file.inside, await this.stateOf(file.inside));
          copied.push(file);
        }
      }
    }
    return [
      ...(copied.length === 0
        ? []
        : [`"${id}" runs on copies of these files: ${copied.map(shownFile).join(', ')}.`]),
      ...left,
      ...lines,
    ];
  }

  /**
   * Whether a node names what the real output folder holds, besides the files that the compile writes,
   * or names any of it in a way that leads the tool to the real folder.
   *
   * @param compiled - The path of each of those files in the output folder.
   */
  isNamed(compiled: readonly string[]): boolean {
    return [...this.names.values()].some(
      ({ named, isNeeded }) => isNeeded || named.some((inside) => !compiled.includes(inside)),
    );
  }

  /** The line on the nodes whose tools can reach real files that the command does not see. */
  reachLines(): string[] {
    const ids = [...this.names.values()]
      .filter(({ reaches }) => reaches)
      .map(({ node }) => `"${node.id}"`);
    return ids.length === 0
      ? []
      : [
          `A folder or a name pattern can lead the tools of these nodes to real files, which the command does not check: ${ids.join(', ')}.`,
        ];
  }

  /** The real path of each file that the run copied, by the path of its copy in the output folder. */
  copied(): Map<string, string> {
    return new Map(
      [...this.names.values()]
        .flatMap(({ files }) => files)
        .filter(({ inside }) => this.made.has(inside))
        .map(({ inside, real }) => [inside, real]),
    );
  }

  /**
   * What the copy of each file holds before a tool writes it, by the file's real path, and by the path
   * that its link leads to. The run read it as it planned, so a later change to the file is not in it.
   */
  held(): Map<string, Uint8Array> {
    return new Map(
      [...this.names.values()]
        .flatMap(({ files }) => files)
        .flatMap(({ real, leadsTo = real, bytes }) =>
          bytes === undefined ? [] : [real, leadsTo].map((at): [string, Uint8Array] => [at, bytes]),
        ),
    );
  }

  /** What the failure of a node's tool says of the copies that it ran on, or nothing with none. */
  failureOf(id: string): string {
    const { files, unfound } = this.names.get(id)!;
    const copied = files.filter(({ inside }) => this.made.has(inside)).map(shownFile);
    return [
      ...(copied.length === 0
        ? []
        : [
            ` It ran on copies of these files: ${copied.join(', ')}. A real compile runs it on the files themselves.`,
          ]),
      ...unfound.map((each) => ` ${each}`),
    ].join('');
  }

  /** Removes a copy, for a file that the compile writes in its place. */
  async remove(inside: string): Promise<void> {
    if (this.made.delete(inside)) {
      await this.fileSystem.rm(path.join(this.output, inside), { force: true });
    }
  }

  /**
   * The path of each copy that no tool wrote, which is no file that the run made.
   *
   * @param written - The path of each file that the compile wrote, which the run made in any case.
   */
  async untouched(written: readonly string[]): Promise<string[]> {
    const left: string[] = [];
    for (const [inside, made] of this.made) {
      const isLeft =
        !written.includes(inside) &&
        (await isThere(this.fileSystem, path.join(this.output, inside)));
      if (isLeft && made === (await this.stateOf(inside))) {
        left.push(inside);
      }
    }
    return left;
  }
}

/**
 * Plans the copies of the files that the nodes of a run name. It makes nothing.
 *
 * @param nodes - The nodes that the run runs a tool for.
 * @param input - The real places, where the run works, and what reads the files.
 * @throws CompileGraphError Where a node needs a file behind a link that leads out of the output folder.
 */
export async function planCopies(
  nodes: readonly ToolNode[],
  { places, fileSystem, committed }: CopiesInput,
): Promise<FileCopies> {
  const given = path.resolve(places.outputFolder);
  const real = await realPath(fileSystem, given);
  const own = [places.project, scriptsIn(places.grimspec), path.dirname(places.folder.own)];
  const reals: RealPlaces = {
    fileSystem,
    committed,
    output: { given, real },
    outputName: path.join(real, path.relative(given, outputName(path.resolve(places.output)))),
    own: await Promise.all(own.map((each) => realPath(fileSystem, path.resolve(each)))),
  };
  const names: NodeNames[] = [];
  for (const node of nodes) {
    names.push(await readNode(node, reals, places.folder));
  }
  return new FileCopies(names, places.folder.output, fileSystem);
}
