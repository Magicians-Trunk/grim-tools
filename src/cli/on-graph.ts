/** What runs scriv-tools' own command in the order of the compile graph that a `.grimspec` keeps. */
import { disk } from '@magicians/filesystem/disk';
import { UsageError } from '@magicians/command-line/errors';
import type { CompileGroup } from 'scriv-tools';
import { projectAt } from 'scriv-tools/cli';
import type { OrderReader } from 'scriv-tools/cli';
import { orderAt } from './graph-order-reader.ts';
import type { GraphTools, GraphTrial } from './graph-order-reader.ts';
import { placeAt } from './opened.ts';
import type { ProjectGiven } from './opened.ts';
import { compileGroupIn } from '../compile/graph-order.ts';
import { readGrimSpecGraph } from '../graph/grimspec-graph.ts';

/** The compile group that the graph of a `.grimspec` keeps, if it keeps one. */
async function keptGroup(grimspec: string | undefined): Promise<CompileGroup | undefined> {
  const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
  return graph && compileGroupIn(graph);
}

/** The value of `--group` that names a collection, by its ID, in the project at a path. */
async function collectionValue(scriv: string, id: string): Promise<string> {
  const { collections } = await projectAt(scriv);
  const named = collections.find((collection) => collection.id === id);
  const first = collections.find(({ title }) => title === named?.title);
  if (named === undefined || first !== named) {
    throw new UsageError(
      `The compile graph keeps the collection "${id}" as its compile group, which ${named === undefined ? 'the project does not have' : `shares its title, "${named.title}", with another`}. Give the group with --group.`,
      ['group'],
    );
  }
  return `collection:${named.title}`;
}

/**
 * The value of `--group` for the compile group that the graph of a `.grimspec` keeps, or none where
 * it keeps none. Then scriv-tools goes on in the order of `startGroup`: it takes the group that the
 * project itself keeps, and says so, or else the Draft folder.
 *
 * @param scriv - The project's `.scriv` folder.
 * @param grimspec - Its `.grimspec`, if it has one.
 * @throws UsageError For a collection that `--group` can't name, and for chosen items.
 */
export async function graphGroup(
  scriv: string,
  grimspec: string | undefined,
): Promise<string | undefined> {
  const group = await keptGroup(grimspec);
  switch (group?.kind) {
    case 'container':
      return `id:${group.id}`;
    case 'collection':
      return await collectionValue(scriv, group.id);
    case 'selection':
      throw new UsageError(
        'The compile graph keeps chosen items as its compile group, which only GrimSpec compiles. Give the group with --group.',
        ['group'],
      );
    default:
      // The Draft folder's kind is its value of --group too.
      return group?.kind;
  }
}

/** What a command with no compile group of its own says, where the graph keeps one. */
const GROUP_LEFT_OUT =
  'The compile graph keeps a compile group, which only project compile and project uncompile take. This command goes by the Draft folder.\n';

/**
 * Runs scriv-tools' own command on the `.scriv` that a command line names, in the order of the graph
 * that its `.grimspec` keeps.
 */
export async function onGraph<
  Args extends ProjectGiven & { quiet?: boolean | undefined; group?: string | undefined },
  Result,
>(
  { grimspec: beside, ...args }: Args,
  run: (args: Omit<Args, 'grimspec'>, order: OrderReader) => Promise<Result>,
  tools?: GraphTools | GraphTrial,
): Promise<Result> {
  const { scriv, grimspec } = await placeAt({ project: args.project, grimspec: beside });
  if (args.quiet !== true && args.group === undefined) {
    const kept = await keptGroup(grimspec);
    if (kept !== undefined && kept.kind !== 'draft') {
      process.stderr.write(GROUP_LEFT_OUT);
    }
  }
  return await run({ ...args, project: scriv }, orderAt(scriv, grimspec, args.quiet, tools));
}
