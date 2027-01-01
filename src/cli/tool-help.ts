/** What the help of the compile and of the uncompile says of the tools of the graph. */
import { COPY_LIMIT_MB } from '../run/output-files.ts';

/** What the help of the commands that run tools on copies says of the files that a node names. */
const COPIES_FILES = `There, a tool gets a copy of each file of the output folder that its node names, up to ${COPY_LIMIT_MB} MB for one node. Where a tool changes a real file that its node names, the command says so and exits with 6. `;

/** What the help of the commands that run tools says of the question before them. */
export const ASKS_FIRST =
  'Before the tools of a project run, the command shows them and asks. A yes holds on this computer until one of them changes. ' +
  'With no yes, it changes nothing and exits with 1. With no terminal, it needs a yes from before, or --allow-tools. ';

/** What `--no-input` does to that question, after what else it does. */
export const NO_QUESTION =
  'It also turns off the question about the tools of the project. With no yes from before, the command then needs --allow-tools.';

/** What the help of `project compile` says of the tools of the graph. */
export const COMPILE_RUNS_TOOLS =
  'It also runs the pre-process nodes, the scripts in place of a step, and the nodes of After Compile. ' +
  'These tools can change the project itself. ' +
  ASKS_FIRST +
  'With --dry-run or --check, it runs no tool, and names each one that it left out. ' +
  'To stdout, the tools run on copies, and no Make Project node runs. ' +
  COPIES_FILES +
  'A compile to stdout runs no node of After Compile. ' +
  'When a tool fails where its chain stops, the command fails.';

/** What the help of `project uncompile` says of the tools of the graph. */
export const RUNS_TOOLS =
  'It compares with the whole compile: it also runs the pre-process nodes, the scripts in place of a step and the post nodes of the compile graph. ' +
  ASKS_FIRST +
  'With --dry-run, it runs no tool, and names each one that it left out. A change that it shows can then be the work of a tool. ' +
  'Each tool runs on copies in a folder of the .grimspec, which the command removes. A Make Project node does not run. ' +
  COPIES_FILES +
  'When a tool fails where its chain stops, or a node names the real output or the real .scriv, the command changes nothing and fails.';
