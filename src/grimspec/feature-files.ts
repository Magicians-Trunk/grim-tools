/**
 * What GrimSpec keeps for a project beside its `.scriv`, at the top of the `.grimspec` around it:
 * choices Scrivener has no place for, one file for each feature. Every file is optional, so a
 * project reads correctly without it, in Scrivener and in GrimSpec. A file is there only while it keeps
 * something. Each path is where the window holds the file, from the project's folder `dir` there
 * (see: `inWindow`).
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import {
  bytesIfThere,
  markdownStyleSchema,
  SCRIVENER_STYLE,
  SUFFIX_FILES,
  textBytes,
  withMarkdownStyle,
} from 'scriv-tools';
import type {
  ChosenRoles,
  FileReads,
  MarkdownStyle,
  ScrivenerModel,
  SuffixFiles,
} from 'scriv-tools';
import { removeIn, writeIn } from './file-steps.ts';
import { featureFile, featureText } from './grimspec-format.ts';
import { besideProject, inWindow } from './kept-files.ts';
import { projectPreviewPlace } from './preview-place.ts';
import type { PreviewPlace } from './preview-place.ts';

/**
 * How the compile of a `.grimspec` writes Markdown where it keeps no choice: as Scrivener does, with
 * the marks of bold, italics and struck text around the code in that text too, and with each numbered
 * list from its own number, also after a block in one of its items. An empty line stands after a table at
 * the end of a section.
 */
export const GRIMSPEC_STYLE: Required<MarkdownStyle> = {
  ...SCRIVENER_STYLE,
  looksAroundCode: true,
  listNumbers: 'own',
  tablesApart: true,
};

/**
 * Where the window holds one feature's file, beside the project's folder.
 *
 * @param dir - The project's folder in the window, such as `/p.scriv`.
 * @param feature - The feature, such as `spelling`.
 */
export const keptFile = (dir: string, feature: string) =>
  inWindow(dir, besideProject(featureFile(feature)));
const stylesFile = (dir: string) => keptFile(dir, 'styles');
const spellingFile = (dir: string) => keptFile(dir, 'spelling');
const stitchFile = (dir: string) => keptFile(dir, 'stitch');
const typographyFile = (dir: string) => keptFile(dir, 'typography');
const compileFile = (dir: string) => keptFile(dir, 'compile');

/**
 * A file of a project's choices that holds no JSON object, such as one with the marks of a merge
 * conflict. A call stops on it, since the next write would drop what the person has there.
 */
export class KeptFileError extends Error {
  /**
   * @param file - The file's path.
   * @param cause - What the read of its JSON says, if it is no JSON.
   */
  constructor(file: string, cause?: unknown) {
    super(
      `${file} does not hold a JSON object, so nothing was written to it. Correct the file, such as the marks of a merge conflict in it, or delete it.`,
      { cause },
    );
  }
}

/** The JSON of a feature's file. */
function jsonOf(bytes: Uint8Array, file: string): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (failed) {
    throw new KeptFileError(file, failed);
  }
}

/**
 * What a feature's file holds, or nothing where there is no file. A read that fails stops the call: as
 * none, the next write would drop what the file holds.
 *
 * @param reads - The files that hold the project.
 * @param file - Where the window holds the feature's file (see: `keptFile`).
 * @throws KeptFileError Where the file holds no JSON object.
 */
export async function readKept(reads: FileReads, file: string): Promise<object | undefined> {
  const bytes = await bytesIfThere(reads, file);
  if (!bytes) {
    return undefined;
  }
  const held = jsonOf(bytes, file);
  if (typeof held !== 'object' || held === null || Array.isArray(held)) {
    throw new KeptFileError(file);
  }
  return held;
}

/**
 * Writes what a feature's file holds, the same way every time, whatever the file held. The file goes
 * where there is nothing to keep.
 */
async function replaceKept(files: FileCalls, file: string, value: object): Promise<void> {
  await (Object.keys(value).length === 0
    ? removeIn(files, file)
    : writeIn(files, file, textBytes(featureText(value))));
}

/**
 * Keeps what a feature's file holds, where the file there can be read.
 *
 * @throws KeptFileError Where the file there holds no JSON object. It stays as it is.
 */
async function writeKept(files: FileCalls, file: string, value: object): Promise<void> {
  await readKept(files, file);
  await replaceKept(files, file, value);
}

/** A feature that keeps a file of the person's choices. */
export type KeptFeature = 'compile' | 'spelling' | 'stitch' | 'styles' | 'typography';

/** The features that keep a file of the person's choices, which a merge can leave broken. */
const KEPT_FEATURES: readonly KeptFeature[] = [
  'compile',
  'spelling',
  'stitch',
  'styles',
  'typography',
];

/**
 * What a read of a feature's file gives, or `none` where the file holds no JSON object. It is for what
 * only shows the choices, so that the project opens. A write, and a compile, read the file with no
 * `none`, and stop.
 *
 * @throws Any other failure of the read.
 */
export async function noneIfBroken<Kept>(read: Promise<Kept>, none: Kept): Promise<Kept> {
  try {
    return await read;
  } catch (failed) {
    if (failed instanceof KeptFileError) {
      return none;
    }
    throw failed;
  }
}

/**
 * The name of each file of choices that is there and holds no JSON object, by its feature. The person
 * must correct it.
 */
export async function brokenFiles(
  reads: FileReads,
  dir: string,
): Promise<ReadonlyMap<KeptFeature, string>> {
  const broken = new Map<KeptFeature, string>();
  for (const feature of KEPT_FEATURES) {
    const held = readKept(reads, keptFile(dir, feature)).then((): boolean => false);
    if (await noneIfBroken(held, true)) {
      broken.set(feature, featureFile(feature));
    }
  }
  return broken;
}

/** The roles Scrivener ties to styles only by name, which the person may give to other styles. */
const CHOSEN: (keyof ChosenRoles)[] = ['quote', 'code', 'codeSpan', 'strong', 'emphasis'];

/**
 * The styles that the person chose for roles in place of Scrivener's names for them, such as
 * `{"roles":{"quote":"Aside"}}`. The editor reads these. A compile format never decides them. A file
 * that holds no JSON object gives none, so that the project opens. No call writes over it.
 */
export async function readChosenRoles(reads: FileReads, dir: string): Promise<ChosenRoles> {
  const kept = await noneIfBroken(readKept(reads, stylesFile(dir)), undefined);
  const roles: unknown = Reflect.get(kept ?? {}, 'roles');
  const chosen: ChosenRoles = {};
  for (const role of CHOSEN) {
    const style: unknown = roles && typeof roles === 'object' && Reflect.get(roles, role);
    if (typeof style === 'string') {
      chosen[role] = style;
    }
  }
  return chosen;
}

/**
 * How a project's stitch picks and orders its documents: in the order of the binder's selection, or
 * as the compile writes them.
 */
export type StitchOrder = 'selected' | 'compiled';

/**
 * How the project's stitch orders its documents: as compiled output, unless the project keeps
 * another order.
 */
export async function readStitchOrder(reads: FileReads, dir: string): Promise<StitchOrder> {
  const kept = await readKept(reads, stitchFile(dir));
  return kept && Reflect.get(kept, 'order') === 'selected' ? 'selected' : 'compiled';
}

/**
 * Keeps how the project's stitch orders its documents. As compiled output, there is nothing to
 * keep. The file holds only this choice, so the write replaces it with no read.
 */
export async function writeStitchOrder(
  files: FileCalls,
  dir: string,
  order: StitchOrder,
): Promise<void> {
  await replaceKept(files, stitchFile(dir), order === 'compiled' ? {} : { order });
}

/**
 * The words ignored in the project, such as `{"ignored":["wrold"]}`. The `.scriv` keeps no list of
 * them (L&L manual 15.2.5, Using the Spell Check Window), so the project keeps them here from one
 * opening to the next.
 */
export async function readIgnoredWords(reads: FileReads, dir: string): Promise<string[]> {
  const ignored: unknown = Reflect.get((await readKept(reads, spellingFile(dir))) ?? {}, 'ignored');
  return Array.isArray(ignored) ? ignored.filter((word) => typeof word === 'string') : [];
}

/** Keeps the words ignored in the project, in order, one on each line. With none, there is nothing to keep. */
export async function writeIgnoredWords(
  files: FileCalls,
  dir: string,
  ignored: string[],
): Promise<void> {
  const kept = ignored.length === 0 ? {} : { ignored: ignored.toSorted() };
  await writeKept(files, spellingFile(dir), kept);
}

/**
 * The sample text the person gave each style, by the style's ID, such as
 * `{"samples":{"<ID>":"Install"}}`. The Styles tab shows each beside what a format writes for it.
 */
export async function readSamples(reads: FileReads, dir: string): Promise<Record<string, string>> {
  const samples: unknown = Reflect.get((await readKept(reads, stylesFile(dir))) ?? {}, 'samples');
  if (!samples || typeof samples !== 'object') {
    return {};
  }
  return Object.fromEntries(Object.entries(samples).filter(([, text]) => typeof text === 'string'));
}

/**
 * Keeps each style's sample text, by the style's ID, beside the roles the same file keeps. A file
 * that then keeps nothing goes.
 */
export async function writeSamples(
  files: FileCalls,
  dir: string,
  samples: Record<string, string>,
): Promise<void> {
  const file = stylesFile(dir);
  const kept: object = { ...(await readKept(files, file)) };
  Reflect.deleteProperty(kept, 'samples');
  const value = Object.keys(samples).length > 0 ? { ...kept, samples } : kept;
  await writeKept(files, file, value);
}

/**
 * What a project keeps of its typography: the preset it names, if it names one, and what it keeps of
 * each style, by the style's ID. The window says which fonts and sizes there are.
 */
export interface KeptTypography<Font> {
  /** The name of the preset that the project uses. None where the person set each style. */
  preset?: string;
  /** The font of each style that the project changes, by the style's ID. */
  styles: Record<string, Font>;
}

/**
 * What the project keeps of its typography, such as
 * `{"preset":"Serif","styles":{"<ID>":{"family":"sans","size":1.25}}}`.
 */
export async function readTypography(
  reads: FileReads,
  dir: string,
): Promise<KeptTypography<unknown>> {
  const kept = (await readKept(reads, typographyFile(dir))) ?? {};
  const preset: unknown = Reflect.get(kept, 'preset');
  return {
    ...(typeof preset === 'string' ? { preset } : {}),
    styles: { ...Object(Reflect.get(kept, 'styles')) },
  };
}

/** Keeps the project's typography. With no preset and no style, there is nothing to keep. */
export async function writeTypography(
  files: FileCalls,
  dir: string,
  { preset, styles }: KeptTypography<object>,
): Promise<void> {
  const file = typographyFile(dir);
  const value = {
    ...(preset === undefined ? {} : { preset }),
    ...(Object.keys(styles).length > 0 ? { styles } : {}),
  };
  await writeKept(files, file, value);
}

/**
 * Where the project says the compile's preview writes its files for the post nodes that run with
 * it, if it says. A folder is relative to the `.grimspec`.
 */
export const keptPreviewPlace = async (
  reads: FileReads,
  dir: string,
): Promise<PreviewPlace | undefined> =>
  projectPreviewPlace(await readKept(reads, compileFile(dir)));

/**
 * Keeps one of the compile's choices in the project's compile file, beside the others it keeps.
 * With `undefined`, the choice is the default and goes. A file that then keeps nothing goes.
 */
async function keepCompileChoice(
  files: FileCalls,
  dir: string,
  key: string,
  value: object | string | undefined,
): Promise<void> {
  const file = compileFile(dir);
  const kept: object = { ...(await readKept(files, file)) };
  Reflect.deleteProperty(kept, key);
  const choices = value === undefined ? kept : { ...kept, [key]: value };
  await writeKept(files, file, choices);
}

/** Keeps where the preview writes its files. In the `.grimspec`'s own folder, there is nothing to keep. */
export const writePreviewPlace = (files: FileCalls, dir: string, place: PreviewPlace) =>
  keepCompileChoice(files, dir, 'preview', place.to === 'grimspec' ? undefined : place);

/** The default of which files the Document suffix ends: every file, the first choice. */
const [EVERY_FILE] = SUFFIX_FILES;

/**
 * Which files of a compile to many files end with the format's Document suffix, such as
 * `{"documentSuffix":"last"}`: every file, unless the project keeps the last file only.
 */
export async function keptSuffixFiles(reads: FileReads, dir: string): Promise<SuffixFiles> {
  const file = await readKept(reads, compileFile(dir));
  const kept: unknown = Reflect.get(file ?? {}, 'documentSuffix');
  return SUFFIX_FILES.find((choice) => choice === kept) ?? EVERY_FILE;
}

/** Keeps which files the Document suffix ends. For every file, there is nothing to keep. */
export const writeSuffixFiles = (files: FileCalls, dir: string, chosen: SuffixFiles) =>
  keepCompileChoice(files, dir, 'documentSuffix', chosen === EVERY_FILE ? undefined : chosen);

/**
 * How the compile of a project writes lists and the dash row of tables, such as
 * `{"markdown":{"listMark":"-"}}`. A setting that the project does not keep is as
 * `GRIMSPEC_STYLE` has it, and so is each one where the file holds a style that makes no sense.
 */
export async function keptMarkdownStyle(
  reads: FileReads,
  dir: string,
): Promise<Required<MarkdownStyle>> {
  const file = await readKept(reads, compileFile(dir));
  const kept = markdownStyleSchema.safeParse(Reflect.get(file ?? {}, 'markdown'));
  return { ...GRIMSPEC_STYLE, ...kept.data };
}

/** Whether the project's compile file says anything of how the compile writes lists and tables. */
export const keepsMarkdownStyle = async (reads: FileReads, dir: string): Promise<boolean> =>
  'markdown' in ((await readKept(reads, compileFile(dir))) ?? {});

/**
 * A model whose compile writes lists, tables and marks beside code as its project keeps it. A project
 * in a `.grimspec` names each setting, also one that is Scrivener's own, so that an inner item in a list
 * style keeps its indent. One that it keeps no choice of is as `GRIMSPEC_STYLE` has it. A `.scriv` with no `.grimspec` that keeps no style compiles as Scrivener does. With one, it still sets no table apart from the next section.
 *
 * @param model - The model.
 * @param reads - The files that hold the project.
 * @param dir - The project's folder in the window, such as `/p.scriv`.
 * @param isAlone - Whether no `.grimspec` is around the project.
 */
export const inKeptMarkdownStyle = async <Model extends ScrivenerModel>(
  model: Model,
  reads: FileReads,
  dir: string,
  isAlone = false,
): Promise<Model> =>
  isAlone && !(await keepsMarkdownStyle(reads, dir))
    ? model
    : withMarkdownStyle(model, {
        ...(await keptMarkdownStyle(reads, dir)),
        ...(isAlone && { tablesApart: false }),
      });

/** Keeps how the compile writes lists and tables. Each setting that is as `GRIMSPEC_STYLE` has it goes. */
export function writeMarkdownStyle(
  files: FileCalls,
  dir: string,
  style: Required<MarkdownStyle>,
): Promise<void> {
  const usual = new Map<string, unknown>(Object.entries(GRIMSPEC_STYLE));
  const own = Object.entries(style).filter(([key, value]) => usual.get(key) !== value);
  return keepCompileChoice(
    files,
    dir,
    'markdown',
    own.length === 0 ? undefined : Object.fromEntries(own),
  );
}

/**
 * The folder of the compiled files that the project keeps for the uncompile, such as
 * `{"compiledFolder":"../docs"}`, if it keeps one. It is relative to the `.grimspec`, so no machine's
 * path is committed.
 */
export async function keptCompiledFolder(
  reads: FileReads,
  dir: string,
): Promise<string | undefined> {
  const file = await readKept(reads, compileFile(dir));
  const kept: unknown = Reflect.get(file ?? {}, 'compiledFolder');
  return typeof kept === 'string' && kept !== '' ? kept : undefined;
}

/** Keeps the folder of the compiled files, by its path from the `.grimspec`. With none, it goes. */
export const writeCompiledFolder = (files: FileCalls, dir: string, folder: string | undefined) =>
  keepCompileChoice(files, dir, 'compiledFolder', folder);
