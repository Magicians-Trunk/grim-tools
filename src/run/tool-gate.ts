/** What the gate before a graph's tools takes and gives, and what its question shows. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type { CompileGraph } from '../graph/compile-graph.ts';
import type { ProjectToAllow } from './made-outside.ts';
import type { CommittedReader } from './output-files.ts';
import type { AROUND, OwnTool } from './own-tools.ts';
import type { CompilePlaces } from './planned-runs.ts';
import type { NamedFile, ProjectPlaces } from './tool-files.ts';
import type { ToolsYes } from './tool-yes.ts';
import type { ChainTools } from './tools.ts';

/** Where a tool runs, as a yes covers it. */
export interface AllowedPlace {
  /** The real path of the folder that it runs in. */
  folder: string;
  /** The hash of that path, and for an ingest, of the real path of the folder that the ingest reads. */
  hash: string;
}

/** A tool of the graph, as the question shows it. */
export interface ToolToAllow extends OwnTool {
  /** The files in the project that it runs. */
  files: readonly NamedFile[];
  /** The hash of the settings that say how it runs, and of its stage. */
  hash: string;
  /** Where it runs. None for a folder that the caller makes for the run. */
  place?: AllowedPlace | undefined;
  /** The person said yes to it as it is now. */
  allowed: boolean;
}

/** What the question shows: a tool, or a Make Project node that writes outside the project's own folders. */
export type NodeToAllow = ToolToAllow | ProjectToAllow;

/** What a gate needs of its caller. */
export interface ToolGateInput
  extends Omit<ProjectPlaces, 'project' | 'copiesFrom'>, CompilePlaces {
  /** The file system that holds the project, and the places that its nodes write to. */
  fileSystem: FileCalls;
  /** The person's home folder. A git work tree around it does not count as the project's own. */
  home: string;
  /** The whole graph, whose tools around the compile or the ingest the question lists. */
  graph: CompileGraph;
  /** What the tools run around. */
  around: (typeof AROUND)[number];
  /**
   * The run starts the scripts in the place of a step of the compile too, so the question lists them.
   * With none, the caller runs no such script.
   */
  scripts?: boolean;
  /**
   * The run makes the projects of the Make Project nodes, so the question lists each one that goes outside
   * the project's own folders. With none, the caller makes no project.
   */
  projects?: boolean;
  /**
   * For a run with a preview: the folder that takes the preview's files, if there is one. The tools
   * after the compile run there. Those before it run in a folder that the caller makes for the run, and
   * removes after it, so the yes needs to cover no folder for them.
   */
  preview?:
    | {
        /** The full path of that folder. None where the caller makes one for the run. */
        folder: string | undefined;
      }
    | undefined;
  /** Reads a file as the last commit of the project has it. */
  committed: CommittedReader;
  /** The run takes the tools and the copies of the last commit, not those of the project now. */
  runsCommitted?: boolean;
  /** The yes that the caller keeps for the project, if there is one. */
  yes: () => ToolsYes | undefined;
  /** Keeps a yes for the project. */
  keep: (yes: ToolsYes) => void;
  /**
   * Asks the person whether the nodes may run.
   *
   * @param nodes - Each tool around the compile or the ingest that is on, and each Make Project node that
   *   writes outside the project's own folders.
   * @param again - The person said yes to such nodes before, and one changed since.
   */
  ask: (nodes: readonly NodeToAllow[], again: boolean) => Promise<boolean>;
}

/** What asks before the tools of a graph run. */
export interface ToolGate {
  /**
   * Whether these nodes may run. It asks where one has no yes as it is now.
   *
   * @throws CompileGraphError Where a node takes the formats' scripts, and one of them is a link.
   */
  allowed: (ids: readonly string[]) => Promise<boolean>;
  /**
   * The tools of a chain, where each run is checked again right before it starts, as the system gets
   * it, and each project right before a node makes it. A no holds for the rest of the chain.
   *
   * @param refused - What the node's output says of a tool that may not run, or of a project that a node
   *   may not make.
   */
  guarded: <Tools extends ChainTools>(tools: Tools, refused: (given: Refused) => string) => Tools;
}

/** What a no kept from its run. */
export interface Refused {
  /** The program, or the path of the project that a node was to make. */
  program: string;
  /** It is a project that a node was to make. */
  isProject?: true;
}
