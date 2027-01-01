/**
 * What the nodes of a run on copies name. A file of the real output folder gets a copy. A file outside
 * it runs in its real place, so the run watches it. The rest is lines that a person should know.
 */
import * as path from 'pathe';
import picomatch from 'picomatch';
import { CompileGraphError } from '../compile/compile-graph-error.ts';
import { OWN_PLACES } from '../graph/post-arguments.ts';
import { PATH_LIKE, pathsInText, pathWords, swapped } from './named-words.ts';
import type { PathWord, Swap } from './named-words.ts';
import { COPY_LIMIT, insideOutput, leavingLink, outputFile } from './output-files.ts';
import type { OutputFile, RealPlaces } from './output-files.ts';
import { isIn, realPath } from './real-paths.ts';
import type { RunPlace } from './run-folder.ts';
import { shownText } from './tool-lines.ts';
import type { ToolNode } from './tool-nodes.ts';

/** The placeholder for the path and name that the compile saves to, as a node writes it. */
const OUTPUT_NAME = '<$outputname>';

/** The start of a placeholder that names a place of the run's own. */
const PLACEHOLDER = '<$';

/** How a node names a file of the project itself. */
const OWN_ADVICE = `Write ${OWN_PLACES.project} or ${OWN_PLACES.grimspec} in the node.`;

/** The part of a path from the first name that the shell or the tool fills in. */
const FROM_FILLED = /\/[^/]*[*?[{$`].*$/s;

/** A list of the files that a tool leaves out, whose names are no files that it reads. */
const IGNORE_LIST = /ignore$/i;

/** The first bytes of a text in UTF-16, in either byte order. */
const UTF_16 = ['255,254', '254,255'];

/** What one node names. */
export interface NodeNames {
  /** The node, with the full path of each copied file led to its copy. */
  node: ToolNode;
  /** The files to copy, each before those that it names. */
  files: OutputFile[];
  /** The folders of the output that the run makes besides, by their paths in it. */
  folders: string[];
  /**
   * A full path of the node, or its folder, is in the output folder, and the run led it to the copies.
   * So the node can't run with no copy.
   */
  isNeeded: boolean;
  /** Each file and folder that the node names in the output folder, from there, with a copy or not. */
  named: string[];
  /** The real files that the tool can change. */
  watched: string[];
  /** The tool can reach real files that the node does not name. */
  reaches: boolean;
  /** What a person should know before the tool runs. */
  lines: string[];
  /** The names in a copied file that lead to no file, for the error of a tool that fails. */
  unfound: string[];
}

/** Whether two words of a text share a part of it. */
const overlaps = (a: PathWord, b: PathWord) => a.start < b.end && b.start < a.end;

/** The text of a file. None for one that is no text, or whose text the command can't read. */
function textOf(bytes: Uint8Array): { text?: string; isUnread: boolean } {
  if (UTF_16.includes(bytes.subarray(0, 2).join(','))) {
    return { isUnread: true };
  }
  if (bytes.includes(0)) {
    return { isUnread: false };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), isUnread: false };
  } catch {
    return { isUnread: true };
  }
}

/** The real folder that relative paths lead from, and whether the run has one in its place. */
interface LeadsFrom {
  folder: string;
  isInRun: boolean;
}

/** Finds what the words of one node name. */
class NodeReader {
  readonly files = new Map<string, OutputFile>();
  readonly folders = new Set<string>();
  readonly watched = new Set<string>();
  readonly lines = new Set<string>();
  readonly unfound = new Set<string>();
  /** Each link out of the output folder on the way to a file that gets no copy. */
  readonly linkedOut = new Set<string>();
  isNeeded = false;
  /** Each file and folder of the output folder that the node names, from there. */
  readonly named = new Set<string>();
  reaches = false;
  private readonly places: RealPlaces;
  private readonly by: string;

  constructor(places: RealPlaces, id: string) {
    this.places = places;
    this.by = `"${id}"`;
  }

  /** A text of the node, with each full path to a copied file led to the folder of the run. */
  async read(
    text: string,
    words: readonly PathWord[],
    from: LeadsFrom,
    runOutput: string = OWN_PLACES.output,
  ): Promise<string> {
    const named: PathWord[] = [];
    const swaps: Swap[] = [];
    for (const at of words) {
      if (!named.some((other) => overlaps(at, other))) {
        const found = await this.word(at, from);
        if (found !== undefined) {
          named.push(at);
          if (found.inside !== undefined) {
            swaps.push({ at, put: at.put(runOutput, found.inside) });
          }
        }
      }
    }
    return swapped(text, swaps);
  }

  /** What a word names, with the path in the output folder where a full path must lead to the run. */
  private async word(at: PathWord, from: LeadsFrom): Promise<{ inside?: string } | undefined> {
    const value = at.word
      .replaceAll(OWN_PLACES.output, this.places.output.real)
      .replaceAll(OUTPUT_NAME, this.places.outputName);
    if (value === '' || value.includes(PLACEHOLDER)) {
      return undefined;
    }
    const isFull = path.isAbsolute(value);
    const file = path.resolve(from.folder, value);
    const inside = await insideOutput(this.places, file);
    const stats = await this.places.fileSystem.stat(file).catch(() => undefined);
    if (inside === undefined) {
      return await this.outside(at, value, file, stats, from);
    }
    if (!isFull && !from.isInRun) {
      // The guard refuses it, since the relative path leads the tool to the real file.
      return undefined;
    }
    if (await this.isOwn(file)) {
      if (isFull || !stats?.isFile()) {
        return undefined;
      }
      this.named.add(inside);
      return this.missed(this.by, value, file, OWN_ADVICE);
    }
    if (inside !== '' && stats !== undefined && (!at.isPart || PATH_LIKE.test(value))) {
      this.named.add(inside);
    }
    const isLed = at.word === value && isFull;
    if (at.isWritten) {
      // The tool writes the file, so it gets a place for it, and nothing of what the real one holds.
      return stats?.isFile() ? this.led(isLed, inside) : undefined;
    }
    if (stats?.isDirectory()) {
      if (!isFull && !at.isPart && inside !== '' && PATH_LIKE.test(value)) {
        this.lines.add(`${this.by} gets no copy of the folder ${shownText(file)}.`);
      }
      return undefined;
    }
    if (at.isPart && !PATH_LIKE.test(value)) {
      return undefined;
    }
    if (await this.take(inside)) {
      return this.led(isLed, inside);
    }
    this.isNeeded ||= isLed && this.linkedOut.size > 0;
    return undefined;
  }

  /** A word that names a file of the run, whose full path must lead there. */
  private led(isFull: boolean, inside: string): { inside?: string } {
    if (!isFull) {
      return {};
    }
    this.isNeeded = true;
    this.folders.add(path.dirname(inside));
    return { inside };
  }

  /** What a word names outside the output folder, where the tool finds the real file itself. */
  private async outside(
    { isPart, isPattern }: PathWord,
    value: string,
    file: string,
    stats: { isFile(): boolean; isDirectory(): boolean } | undefined,
    { isInRun }: LeadsFrom,
  ): Promise<{ inside?: string } | undefined> {
    const isFull = path.isAbsolute(value);
    if (stats?.isFile()) {
      if (isFull || !isInRun) {
        this.watched.add(file);
        return {};
      }
      return this.missed(this.by, value, file);
    }
    if (isFull && stats?.isDirectory() && !isPart) {
      this.reaches = true;
      return {};
    }
    if (isFull && stats === undefined && isPattern) {
      const folder = value.replace(FROM_FILLED, '');
      const above = await this.places.fileSystem.stat(folder).catch(() => undefined);
      this.reaches ||= folder !== '' && above !== undefined;
    }
    return undefined;
  }

  /** Says that a relative path leads to no file in the run, though it does in the real compile. */
  private missed(
    by: string,
    word: string,
    file: string,
    advice = 'A full path leads to it.',
  ): { inside?: string } {
    this.lines.add(
      `${by} names ${shownText(word)}, which is ${shownText(file)} in a real compile. The tool does not find it here. ${advice}`,
    );
    return {};
  }

  private async isOwn(at: string): Promise<boolean> {
    const real = await realPath(this.places.fileSystem, at);
    return this.places.own.some((own) => isIn(own, real));
  }

  /** Takes a file of the output folder, and says whether there is one that it can take. */
  private async take(inside: string): Promise<boolean> {
    if (this.files.has(inside)) {
      return true;
    }
    const leaving = await leavingLink(this.places, inside);
    if (leaving !== undefined) {
      this.linkedOut.add(leaving);
      return false;
    }
    try {
      const file = await outputFile(this.places, inside);
      if (file !== undefined) {
        this.files.set(inside, file);
      }
      return file !== undefined;
    } catch {
      const real = shownText(path.join(this.places.output.real, inside));
      this.lines.add(`${this.by} gets no copy of ${real}, which the command can't read.`);
      return false;
    }
  }

  /**
   * Takes the files that the copied files name from their own folders, and those that they name. It
   * reads none that is over the limit with those before it.
   */
  async follow(): Promise<void> {
    let size = 0;
    // A map goes on to what comes in while it is read.
    for (const file of this.files.values()) {
      const isRead = file.bytes !== undefined && size + file.size <= COPY_LIMIT;
      if (isRead && !IGNORE_LIST.test(file.inside)) {
        size += file.size;
        await this.followOne(file.real, textOf(file.bytes!));
      }
    }
  }

  private async followOne(real: string, { text, isUnread }: ReturnType<typeof textOf>) {
    const by = shownText(real);
    if (isUnread) {
      this.lines.add(
        `The command can't read the text of ${by}, which is not UTF-8. So it copies no file that ${by} names.`,
      );
    }
    const { fromHere, full } = pathsInText(text ?? '');
    for (const word of fromHere) {
      const file = path.resolve(path.dirname(real), word);
      const inside = await insideOutput(this.places, file);
      const isThere = await this.isFile(file);
      if (inside === undefined && isThere) {
        this.missed(by, word, file);
      } else if (inside === undefined || !(await this.take(inside))) {
        this.unfound.add(
          `${by} names ${shownText(word)}, which is no file that the command copies.`,
        );
      }
    }
    for (const file of full) {
      const isGuarded =
        (await insideOutput(this.places, file)) !== undefined || (await this.isOwn(file));
      if (isGuarded && (await this.isFile(file))) {
        this.watched.add(file);
        this.lines.add(
          `${by} names ${shownText(file)} by its full path, so the tool of ${this.by} can change the real file.`,
        );
      }
    }
  }

  private async isFile(at: string): Promise<boolean> {
    const stats = await this.places.fileSystem.stat(at).catch(() => undefined);
    return stats?.isFile() ?? false;
  }
}

/** Finds what a node names, and leads its full paths to the run. */
export async function readNode(
  node: ToolNode,
  places: RealPlaces,
  run: RunPlace,
): Promise<NodeNames> {
  const { settings, id } = node;
  const { arguments: given, environment, inputs = [], shell } = settings;
  const at = settings.folder === undefined ? places.output.real : path.resolve(settings.folder);
  const inside = settings.folder === undefined ? '' : await insideOutput(places, at);
  const reader = new NodeReader(places, id);
  const from = { folder: at, isInRun: inside !== undefined };
  reader.reaches = inside === undefined;
  const args: string[] = [];
  for (const [index, text] of given.entries()) {
    const words = pathWords(text, given[index - 1], shell);
    args.push(await reader.read(text, words, from));
  }
  const variables: [string, string][] = [];
  for (const [name, value] of Object.entries(environment)) {
    // The run fills in no placeholder of an environment value.
    variables.push([name, await reader.read(value, pathWords(value), from, run.output)]);
  }
  const entries = inputs.flatMap((source) => ('files' in source ? source.files : []));
  for (const entry of entries.filter((each) => !picomatch.scan(each).isGlob)) {
    const [whole] = pathWords(entry);
    await reader.read(entry, [whole!], { folder: places.output.real, isInRun: true });
  }
  await reader.follow();
  const isMoved = settings.folder !== undefined && inside !== undefined && reader.files.size > 0;
  const isNeeded = reader.isNeeded || isMoved;
  const [leaving] = reader.linkedOut;
  if (isNeeded && leaving !== undefined) {
    throw new CompileGraphError(
      `"${id}" needs a copy of a file, but ${leaving}. Put the file itself in the place of the link.`,
    );
  }
  return {
    node: {
      ...node,
      settings: {
        ...settings,
        ...(isMoved ? { folder: path.join(run.output, inside) } : {}),
        arguments: args,
        environment: Object.fromEntries(variables),
      },
    },
    files: [...reader.files.values()],
    folders: [...reader.folders, ...(isMoved ? [inside] : [])],
    isNeeded,
    named: [...reader.named],
    watched: [...reader.watched],
    reaches: reader.reaches,
    lines: [
      ...reader.lines,
      ...[...reader.linkedOut].map((each) => `"${id}" gets no copy of a file, because ${each}.`),
    ],
    unfound: [...reader.unfound],
  };
}
