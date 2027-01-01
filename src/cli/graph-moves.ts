/** `graph move` and `graph remove`: the input that each takes, and its run. */
import { UsageError } from '@magicians/command-line/errors';
import type { ArgsDef, CommandContext } from 'citty';
import { writing, writingInput } from 'scriv-tools/cli';
import { z } from 'zod';
import { newChainArg, newChainInput, onArg, onInput, refuseOnAlone } from './graph-add-args.ts';
import { asChange } from './graph-as-change.ts';
import {
  graphArgs,
  graphInput,
  graphRead,
  startingGraph,
  writeGraphFile,
  writtenGraphFile,
} from './graph-file.ts';
import { placeAfter } from './graph-post-options.ts';
import type { BranchPlace, ChainStart, Followed, Place } from '../graph/change-graph.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from '../graph/levels.ts';
import { movedNode } from '../graph/move-node.ts';
import { removeNode } from '../graph/remove-node.ts';

/** The arguments of `graph move`. */
export const graphMoveArgs = {
  ...graphArgs,
  node: { type: 'positional', description: 'The ID of the node to move.', required: true },
  after: {
    type: 'string',
    valueHint: 'node',
    description:
      'The ID of the node to put it after, in the same stage or group. The ID of a stage that holds your own steps stands for the end of it: before-compile, after-compile, before-ingest or after-ingest.',
  },
  before: {
    type: 'string',
    valueHint: 'node',
    description:
      'The ID of the node to put it before, in the same stage or group. The ID of a stage that holds your own steps stands for the end of it: before-compile, after-compile, before-ingest or after-ingest.',
  },
  on: onArg('step'),
  'new-chain': newChainArg('step'),
  ...writing,
} satisfies ArgsDef;

/** The values of `graph move`, before the check that they do not clash. */
const graphMoveValues = z.object({
  ...graphInput,
  node: z.string(),
  after: z.string().optional(),
  before: z.string().optional(),
  on: onInput.optional(),
  'new-chain': newChainInput,
  ...writingInput,
});

/** The options that name a node of the graph for `graph move`. */
const PLACES = ['after', 'before'] as const;

/** The input of `graph move`. */
type GraphMoveInput = z.infer<typeof graphMoveValues>;

/** Refuses two of `--after`, `--before` and `--new-chain`, which name two places, and `--on` alone. */
function refuseBothPlaces(
  input: GraphMoveInput,
  context: z.core.$RefinementCtx<GraphMoveInput>,
): void {
  refuseOnAlone(input, context, 'step');
  if (input['new-chain'] && (input.after !== undefined || input.before !== undefined)) {
    context.addIssue({
      code: 'custom',
      path: ['new-chain'],
      message: 'give one place: --after, --before or --new-chain',
    });
  }
  if (input.after !== undefined && input.before !== undefined) {
    context.addIssue({
      code: 'custom',
      path: ['before'],
      message: 'give --after or --before, not both',
    });
  }
}

/** The whole input of `graph move`. It takes one place. */
export const graphMoveInput = graphMoveValues.superRefine(refuseBothPlaces);

/** Where the options put the node. The schema refuses two places, so with none it stops. */
function placeOf({
  after,
  before,
  on,
  'new-chain': starts,
}: GraphMoveInput): Place | BranchPlace | ChainStart {
  if (starts) {
    return { starts: AFTER_COMPILE };
  }
  if (after !== undefined) {
    return placeAfter(after, on);
  }
  if (before !== undefined) {
    return { before };
  }
  throw new UsageError('Give --after, --before or --new-chain.', ['after', 'before', 'new-chain']);
}

/** How a step ends for another to follow it, as a sentence ends with it. */
const endedOn = (on: NonNullable<Followed['on']>) =>
  typeof on === 'number' ? `on exit code ${on}` : `on ${on}`;

/** What a step after a removed or moved one follows then, or no longer follows, as a sentence. */
function followed({ to, from, on, gone }: Followed): string {
  if (gone) {
    const what = to === BEFORE_COMPILE ? 'The compile' : `"${to}"`;
    return `${what} then no longer follows "${from}", ${endedOn(on!)}.`;
  }
  if (to === BEFORE_COMPILE) {
    return from === undefined
      ? 'The compile then follows no step of your own.'
      : `The compile then follows "${from}".`;
  }
  if (from === undefined) {
    return `"${to}" then starts a chain.`;
  }
  return `"${to}" then follows "${from}"${on === undefined ? '' : `, ${endedOn(on)}`}.`;
}

/** Runs `graph move` on its input. */
export async function runGraphMove(
  _context: CommandContext<typeof graphMoveArgs>,
  input: GraphMoveInput,
) {
  const place = placeOf(input);
  const about = ['node', ...PLACES.filter((name) => input[name] !== undefined)];
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const { graph, follows } = await asChange(about, async () =>
    movedNode(await startingGraph(read, file), input.node, place),
  );
  await writeGraphFile(graph, file, read, { more: { follows }, notes: follows.map(followed) });
}

/** The arguments of `graph remove`. */
export const graphRemoveArgs = {
  ...graphArgs,
  node: { type: 'positional', description: 'The ID of the node to remove.', required: true },
  ...writing,
} satisfies ArgsDef;

/** The whole input of `graph remove`. */
export const graphRemoveInput = z.object({ ...graphInput, node: z.string(), ...writingInput });

/** Runs `graph remove` on its input. */
export async function runGraphRemove(
  _context: CommandContext<typeof graphRemoveArgs>,
  input: z.infer<typeof graphRemoveInput>,
) {
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const { graph, follows } = await asChange(['node'], async () =>
    removeNode(await startingGraph(read, file), input.node),
  );
  await writeGraphFile(graph, file, read, { more: { follows }, notes: follows.map(followed) });
}
