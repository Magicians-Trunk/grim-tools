/** The runs of a graph's tools, as far as the graph tells them before the first tool starts. */
import { stepOutput } from 'scriv-tools';
import { postProgram } from '../graph/post-arguments.ts';
import { postInputFiles } from '../graph/post-inputs.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { OwnTool } from './own-tools.ts';
import { runArguments } from './run-chain.ts';
import type { SavedCompile } from './run-chain.ts';
import type { LookedAt, ProjectPlaces } from './tool-files.ts';
import { inputFiles, inputScripts } from './tool-lines.ts';

/** Where the compile that the tools run around has its files. */
export interface CompilePlaces {
  /**
   * Where the compile saves to, what it saved so far, and the project's `.scriv`. For an ingest, the
   * folder that it reads is the place.
   */
  place: Required<Omit<SavedCompile, 'grimspec' | 'kept'>>;
  /** The path under the output folder of each file in it, for the name patterns of the inputs. */
  list: () => Promise<readonly string[]>;
}

/** The runs of a node's tool and of its input scripts, as far as the graph tells them before. */
export async function plannedRuns(
  settings: OwnTool['settings'],
  { place, grimspec, list, copy }: CompilePlaces & Pick<ProjectPlaces, 'grimspec' | 'copy'>,
): Promise<LookedAt[]> {
  const saved = { ...place, grimspec };
  // A run on copies gets a file of the output folder right before its tool runs. What it compiled is
  // in its own folder already.
  const output = settings.folder === undefined ? copy?.()?.output : undefined;
  const runsIn = {
    folder: settings.folder ?? output?.real ?? saved.outputFolder,
    environment: settings.environment,
  };
  const worksIn = output?.folder;
  const listed = inputFiles(settings).length > 0 ? await list() : [];
  const outputs = new Map([[WRITE_NODE, stepOutput({ written: saved.written })]]);
  const files = postInputFiles(settings.inputs, { ...saved, listed, outputs, printed: new Map() });
  const program = postProgram(settings);
  return [
    ...inputScripts(settings).map((script) => ({
      program: script,
      args: [],
      place: runsIn,
      worksIn,
    })),
    ...runArguments(settings, files, saved).map((args) => ({
      program,
      args,
      place: runsIn,
      worksIn,
    })),
  ];
}
