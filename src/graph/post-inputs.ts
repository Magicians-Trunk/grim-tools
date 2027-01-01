/**
 * The files a post node takes, and the output artifact it makes. Its inputs come from a list set
 * by hand, the output artifact of a node that runs before it, or a script that prints an
 * artifact. Its own artifact comes from a file its tool writes, or from files set by hand. A
 * runner gives what the steps before it made, and these functions work out the lists from them,
 * with no disk.
 */
import * as path from 'pathe';
import picomatch from 'picomatch';
import { nameMatcher, placeholderText, readPlaceholders, stepOutput } from 'scriv-tools';
import type { PlaceholderPart, StepOutput } from 'scriv-tools';
import type { NodeSettings } from './stage-catalog.ts';
import { isOwn, OUTPUT_NAME, outputName } from './post-arguments.ts';

/** Where some of a post node's input files come from. */
export type PostInputSource = NodeSettings<'post'>['inputs'][number];

/** Where the compile saves to, which `<$outputname>` stands for. */
export interface SavedPlace {
  /** The path and name the compile saves to, with its extension. */
  savedAs: string;
  /** The output folder. */
  outputFolder: string;
}

/** What the files of a post node's inputs come from, as the steps before it left them. */
export interface PostSources extends SavedPlace {
  /** The path under the output folder of each file in it, which the patterns set by hand match. */
  listed: readonly string[];
  /** The output artifact of each node that ran before, Write's too, by the node's ID. */
  outputs: ReadonlyMap<string, StepOutput>;
  /** The output artifact that each input's script printed, by the script's full path. */
  printed: ReadonlyMap<string, StepOutput>;
  /** The full path of each file that the compile did not write, since something else changed it. */
  kept?: readonly string[] | undefined;
}

/** The characters that have a meaning in a name pattern. */
const PATTERN_MARKS = /[\\*?[\]{}()!+@|^$]/g;

/** A path as a name pattern that matches only it. */
const literalPattern = (text: string) => text.replace(PATTERN_MARKS, '\\$&');

/** One part of an entry set by hand, with `<$outputname>` as `name`, and any other as written. */
function partOf(part: PlaceholderPart, name: string): string {
  if (part.kind === 'text') {
    return part.text;
  }
  return isOwn(part, OUTPUT_NAME) ? name : placeholderText(part);
}

/** An entry set by hand, with `<$outputname>` filled in as `name`. */
const filledEntry = (entry: string, name: string) =>
  readPlaceholders(entry)
    .map((part) => partOf(part, name))
    .join('');

/**
 * The paths under the output folder of the files that entries set by hand name, in their order. A
 * path is that file. A name pattern names each listed file it matches, in the list's order.
 */
function filesSetByHand(entries: readonly string[], place: SavedPlace, listed: readonly string[]) {
  const name = path.relative(place.outputFolder, outputName(place.savedAs));
  return entries.flatMap((entry) => {
    const pattern = filledEntry(entry, literalPattern(name));
    if (!picomatch.scan(pattern).isGlob) {
      return [filledEntry(entry, name)];
    }
    return listed.filter(nameMatcher([pattern]));
  });
}

/** The full paths of a node's output files that a pattern takes, or all of them without one. */
function nodeFiles(output: StepOutput | undefined, pattern: string | undefined, folder: string) {
  const written = output?.written ?? [];
  if (pattern === undefined) {
    return written;
  }
  const matches = nameMatcher([pattern]);
  return written.filter((file) => matches(path.relative(folder, file)));
}

/** The full path of each file that one source of a post node's inputs gives. */
function sourceFiles(source: PostInputSource, sources: PostSources): readonly string[] {
  if ('files' in source) {
    const files = filesSetByHand(source.files, sources, sources.listed);
    return files.map((file) => path.resolve(sources.outputFolder, file));
  }
  if ('node' in source) {
    return nodeFiles(sources.outputs.get(source.node), source.pattern, sources.outputFolder);
  }
  return sources.printed.get(source.script)?.written ?? [];
}

/**
 * The full path of each file that a post node takes, for `postRuns`: each source's files, in the
 * order of the sources. A file comes once, at its first place. A node with no inputs takes none, and no
 * node takes a file that the compile left as something else changed it.
 */
export function postInputFiles(inputs: readonly PostInputSource[], sources: PostSources): string[] {
  const files = new Set(inputs.flatMap((source) => sourceFiles(source, sources)));
  sources.kept?.forEach((file) => files.delete(file));
  return [...files];
}

/** The full path of the file that a post node's tool writes its output artifact to. */
export function artifactFile(artifact: string, place: SavedPlace): string {
  return path.resolve(place.outputFolder, filledEntry(artifact, outputName(place.savedAs)));
}

/**
 * The output artifact of a post node whose files are set by hand, from the files in the output
 * folder after its tool ran: each that an entry names.
 *
 * @param files - The entries set by hand, each a path or a name pattern under the output folder.
 * @param place - Where the compile saves to.
 * @param listed - The path under the output folder of each file in it.
 */
export function outputSetByHand(
  files: readonly string[],
  place: SavedPlace,
  listed: readonly string[],
): StepOutput {
  const made = filesSetByHand(files, place, listed);
  return stepOutput({ written: made.map((file) => path.resolve(place.outputFolder, file)) });
}
