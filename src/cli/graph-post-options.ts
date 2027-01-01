/**
 * The options of `graph add-post`, `graph add-pre` and `graph add-ingest`, read into a node's place and settings: its
 * branch, its environment, its arguments, where its input files come from, and its output
 * artifact.
 */
import * as path from 'node:path';
import { UsageError } from '@magicians/command-line/errors';
import { TOOL_ARGUMENTS, valuesOf } from 'scriv-tools/cli';
import type { RepeatedValue } from 'scriv-tools/cli';
import type { AddIngestInput, AddNodeInput, AddPostInput, AddPreInput } from './graph-add-args.ts';
import { chainEnds } from '../graph/chain-ends.ts';
import type { BranchPlace, Place } from '../graph/change-graph.ts';
import type { Branch, CompileGraph } from '../graph/compile-graph.ts';
import { BEFORE_COMPILE } from '../graph/levels.ts';
import type { PostInputSource } from '../graph/post-inputs.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';

/** One value of `--env`, as its name and its value, or stops. */
function environmentPair(given: string): [string, string] {
  const equals = given.indexOf('=');
  if (equals < 1) {
    throw new UsageError(`--env takes NAME=VALUE, not ${given}.`, ['env']);
  }
  return [given.slice(0, equals), given.slice(equals + 1)];
}

/** Each value of `--env`, by its name. */
export function environmentOf(env: readonly RepeatedValue[]): Record<string, string> {
  return Object.fromEntries(valuesOf(env).map(environmentPair));
}

/** Where a node goes after the node that `after` names: in its chain, or on the branch `on`. */
export const placeAfter = (after: string, on: Branch | undefined): BranchPlace =>
  on === undefined ? { after } : { after, on };

/**
 * Where a new node of After Compile goes: `--after` and `--on`, or else the end of the chain there.
 * None with `--new-chain`, or where the stage holds no node, so the new one starts a chain.
 */
export function postPlace(
  graph: CompileGraph,
  { after, on, 'new-chain': starts }: Pick<AddPostInput, 'after' | 'on' | 'new-chain'>,
): BranchPlace | undefined {
  if (starts) {
    return undefined;
  }
  if (after !== undefined) {
    return placeAfter(after, on);
  }
  const ends = chainEnds(graph);
  if (ends.length > 1) {
    throw new UsageError(
      `After Compile ends at more than one node: ${ends.map((end) => `"${end}"`).join(', ')}. Give the node to follow with --after, or start a chain with --new-chain.`,
      ['after'],
    );
  }
  return ends[0] === undefined ? undefined : { after: ends[0] };
}

/**
 * Where a new pre-process node goes: `--before`, or `--after` and `--on`, or else the end of Before
 * Compile. The schema refuses `--before` with `--after`, and `--on` with no `--after`.
 */
export function preceded({
  before = BEFORE_COMPILE,
  after,
  on,
}: Pick<AddPreInput, 'before' | 'after' | 'on'>): Place | BranchPlace {
  return after === undefined ? { before } : placeAfter(after, on);
}

/**
 * A new step's tool, and how it runs, from the command's input.
 *
 * @throws UsageError When a value of `--env` is not one that the option takes.
 */
export const toolSettingsOf = (input: AddIngestInput): NodeSettings<'ingest-script'> => ({
  tool: path.resolve(input.tool),
  arguments: input[TOOL_ARGUMENTS],
  ...(input.folder === undefined ? {} : { folder: path.resolve(input.folder) }),
  environment: environmentOf(input.env),
  shell: input.shell,
  stopOnFailure: input['stop-on-failure'],
});

/**
 * A new pre-process node's or post node's settings, from the command's input.
 *
 * @param input - The command's input.
 * @returns The settings.
 * @throws UsageError When a value of `--env` or `--pattern` is not one that the option takes.
 */
export function scriptNodeSettings(input: AddNodeInput): NodeSettings<'pre' | 'post'> {
  const output = outputOf(input);
  return {
    ...toolSettingsOf(input),
    runFor: input['run-for'],
    inputs: inputsOf(input),
    ...(output === undefined ? {} : { output }),
  };
}

/** The options that give where a post node's input files come from, by their keys. */
const INPUT_OPTIONS = ['input-file', 'input', 'input-script', 'pattern'] as const;

/** One value of an option of {@link INPUT_OPTIONS}, with its option. */
interface GivenInput extends RepeatedValue {
  option: (typeof INPUT_OPTIONS)[number];
}

/** The order of two values on the command line. */
const byPlace = (one: RepeatedValue, other: RepeatedValue) => one.at - other.at;

/** Each value of an option of {@link INPUT_OPTIONS}, with its option, in command-line order. */
const givenInputs = (input: AddNodeInput): GivenInput[] =>
  INPUT_OPTIONS.flatMap((option) => input[option].map((given) => ({ ...given, option }))).toSorted(
    byPlace,
  );

/** The source that one input option gives, or a pattern that narrows the `--input` before it. */
function addSource(sources: PostInputSource[], { option, value }: GivenInput): PostInputSource[] {
  if (option === 'input-file') {
    return [...sources, { files: [value] }];
  }
  if (option === 'input-script') {
    return [...sources, { script: path.resolve(value) }];
  }
  if (option === 'input') {
    return [...sources, { node: value }];
  }
  const last = sources.at(-1);
  if (last === undefined || !('node' in last) || last.pattern !== undefined || value === '') {
    throw new UsageError(
      '--pattern takes a name pattern, such as docs/*.md, and comes once after an --input.',
      ['pattern'],
    );
  }
  return [...sources.slice(0, -1), { ...last, pattern: value }];
}

/**
 * Where a new post node's input files come from, in the order of `--input-file`, `--input` and
 * `--input-script` on the command line. A `--pattern` narrows the `--input` before it.
 */
const inputsOf = (input: AddNodeInput) => givenInputs(input).reduce(addSource, []);

/**
 * Where a new node's output artifact comes from: the file of `--output-artifact`, or each
 * `--output`. The schema refuses both.
 */
function outputOf(input: AddNodeInput): NodeSettings<'post'>['output'] {
  const artifact = input['output-artifact'];
  if (artifact !== undefined) {
    return { artifact };
  }
  const files = valuesOf(input.output);
  return files.length > 0 ? { files } : undefined;
}
