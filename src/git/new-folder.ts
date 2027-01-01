/**
 * The move of a `.scriv` into a new project folder beside it, so that its repository holds the
 * project and nothing else of the person's. The `.grimspec` beside the `.scriv` that tracks it goes
 * along.
 *
 * The `.scriv` moves in one step, once the new folder has a copy of the `.grimspec`. The old
 * `.grimspec` goes last, once its copy is on the disk. So a stop at any point leaves the project whole:
 * where it was, or in the new folder. What a stop leaves besides holds only copies, and the next move
 * clears it.
 */
import { heldOnDisk } from 'scriv-tools';
import { isFolder, SCRIV_LIST } from '../grimspec/scriv-list.ts';
import { othersTracked, scrivListText } from '../grimspec/track-scriv.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { grimspecAround } from '../grimspec/grimspec-format.ts';
import { brokenLinks, refuseOpen } from '../convert/check-convert.ts';
import {
  copyWhole,
  isSpare,
  pathsUnder,
  refuseLinks,
  refuseTaken,
  takeAway,
} from '../convert/convert-files.ts';
import type { ConvertFiles } from '../convert/convert-files.ts';
import { ConvertError } from '../convert/convert-words.ts';
import type { ConvertWords } from '../convert/convert-words.ts';
import { takeAwayChecked } from '../convert/proof.ts';
import { namesPlaces, newRun, STAGED, stagedName } from '../convert/run-names.ts';
import { StepsBack } from '../convert/steps-back.ts';

/** The words of the move, which the caller gives in its own language. */
export interface NewFolderWords extends ConvertWords {
  /** The `.grimspec` that tracks the project is in another folder, so the move would lose its place. */
  keptElsewhere(given: { name: string; grimspec: string }): string;
}

/** Where a move puts a project. */
export interface NewFolderPlan {
  /** The new project folder. */
  folder: string;
  /** The place of the `.scriv` in it. */
  scriv: string;
  /** The place of its `.grimspec` in it, if one goes along. */
  grimspec: string | undefined;
  /** What the person should know of, in the caller's words. */
  warnings: string[];
}

/** Whether a path in a `.grimspec` is git's own, whose links lead where git or the person made them lead. */
const isGitOwn = (path: string) => path === '.git' || path.startsWith('.git/');

/** Whether each file that a `.grimspec` holds is in another too. The two lists differ in full paths. */
async function hasAllOf(at: ConvertFiles, one: string, other: string) {
  for (const name of await at.files.readdir(one)) {
    const [from, to] = [at.paths.join(one, name), at.paths.join(other, name)];
    if (name !== SCRIV_LIST && !(await isSpare(at, from, to))) {
      return false;
    }
  }
  return true;
}

/** Whether a folder holds nothing but a copy of the `.grimspec` that is to go in it. */
async function holdsOnlyCopy(at: ConvertFiles, folder: string, grimspec: string | undefined) {
  if (!(await isFolder(at, folder))) {
    return false;
  }
  for (const name of await at.files.readdir(folder)) {
    const isCopy =
      grimspec !== undefined &&
      name === at.paths.basename(grimspec) &&
      (await hasAllOf(at, at.paths.join(folder, name), grimspec));
    if (!isCopy) {
      return false;
    }
  }
  return true;
}

/**
 * Says where a move would put a project. It writes nothing.
 *
 * @param at - Where the project is.
 * @param place - The `.scriv`, and the `.grimspec` that keeps its files.
 * @param words - The words for what stops it.
 * @throws {@link ConvertError} When the project is in a `.grimspec`, is a link, or Scrivener has it
 *   open. Also when something else is at the place of the new folder, and when its `.grimspec` tracks
 *   other projects too, is in another folder, or has a link that leads to no file or out.
 */
export async function planNewFolder(
  at: ConvertFiles,
  { scriv: root, grimspec: beside }: ProjectPlace,
  words: NewFolderWords,
): Promise<NewFolderPlan> {
  const { files, paths } = at;
  const name = paths.basename(root);
  const about = { name, path: root };
  const real = await files.realpath(root);
  if (grimspecAround([root, real], paths) !== undefined) {
    throw new ConvertError('inOne', words.inOne(about));
  }
  if ((await files.lstat(root)).isSymbolicLink()) {
    throw new ConvertError('isLink', words.isLink({ ...about, to: real }));
  }
  await refuseOpen(at, root, words);
  if (beside !== undefined) {
    const given = { name, grimspec: beside };
    const others = await othersTracked(at, beside, [root, real]);
    if (others.length > 0) {
      throw new ConvertError('tracksOthers', words.tracksOthers({ ...given, others }));
    }
    if ((await files.realpath(paths.dirname(beside))) !== paths.dirname(real)) {
      throw new ConvertError('keptElsewhere', words.keptElsewhere(given));
    }
    await refuseLinks(at, beside, words, { keeps: isGitOwn });
  }
  const folder = paths.join(paths.dirname(root), paths.basename(root, paths.extname(root)));
  if (!(await holdsOnlyCopy(at, folder, beside))) {
    await refuseTaken(at, folder, words);
  }
  return {
    folder,
    scriv: paths.join(folder, name),
    grimspec: beside && paths.join(folder, paths.basename(beside)),
    warnings: [
      ...(await brokenLinks(at, root, words, beside === undefined ? [] : [beside])),
      // Only git's own links stay links. The copy holds the file of each other one.
      ...(beside === undefined ? [] : await brokenLinks(at, beside, words, [root], isGitOwn)),
    ],
  };
}

/** Takes away what a move that was stopped left: each folder for this one that holds only copies. */
async function clearLeft(at: ConvertFiles, folder: string, beside: string | undefined) {
  const { files, paths } = at;
  const parent = paths.dirname(folder);
  const start = `${paths.basename(folder)}.`;
  const left = (await files.readdir(parent))
    .filter((name) => name.startsWith(start) && name.endsWith(STAGED))
    .map((name) => paths.join(parent, name));
  for (const each of [folder, ...left]) {
    if (await holdsOnlyCopy(at, each, beside)) {
      await takeAway(at, each);
    }
  }
}

/** Waits until each file of a folder is on the disk itself. A link is no file. */
async function syncAll(at: ConvertFiles, folder: string) {
  for (const { path, isFolder: isInner, isLink } of await pathsUnder(at, folder)) {
    if (!isInner && !isLink) {
      await at.sync(at.paths.join(folder, path));
    }
  }
}

/** Makes the new folder, with the copy of the `.grimspec`, under a name of the run's own first. */
async function makeFolder(
  at: ConvertFiles,
  beside: string | undefined,
  { folder, scriv, grimspec }: NewFolderPlan,
  { words, run, back }: { words: NewFolderWords; run: string; back: StepsBack },
) {
  const { files, paths } = at;
  await clearLeft(at, folder, beside);
  const staged = stagedName(folder, run);
  back.add(() => takeAway(at, staged));
  await files.mkdir(staged);
  if (beside !== undefined && grimspec !== undefined) {
    const copy = paths.join(staged, paths.basename(grimspec));
    await copyWhole(at, beside, copy, { words, keeps: isGitOwn });
    await files.writeFile(paths.join(copy, SCRIV_LIST), scrivListText(at, grimspec, [scriv]));
    await syncAll(at, copy);
  }
  await refuseTaken(at, folder, words);
  await files.rename(staged, folder);
  back.add(async () => {
    if (await holdsOnlyCopy(at, folder, beside)) {
      await takeAway(at, folder);
    }
  });
}

/** Moves a project by its plan: what {@link moveToNewFolder} does once the project is its own. */
async function moveBy(
  at: ConvertFiles,
  place: ProjectPlace,
  words: NewFolderWords,
  plan: NewFolderPlan,
): Promise<NewFolderPlan> {
  const { scriv: root, grimspec: beside } = place;
  const run = newRun();
  const back = new StepsBack();
  try {
    await makeFolder(at, beside, plan, { words, run, back });
    await refuseOpen(at, root, words);
    await at.files.rename(root, plan.scriv);
  } catch (thrown) {
    const failed = namesPlaces(thrown, run);
    if (await back.take()) {
      throw failed;
    }
    const about = { failed, name: at.paths.basename(root), path: root };
    throw new ConvertError('notBack', words.notBack(about), { cause: failed, scriv: root });
  }
  if (beside === undefined || plan.grimspec === undefined) {
    return plan;
  }
  const isGone = await takeAwayChecked(at, beside, run, (now) =>
    hasAllOf(at, now, plan.grimspec!),
  ).catch(() => false);
  return isGone
    ? plan
    : { ...plan, warnings: [...plan.warnings, words.staysBehind({ path: beside })] };
}

/**
 * Moves a `.scriv`, with the `.grimspec` beside it that tracks it, into a new project folder.
 *
 * @param at - Where the project is.
 * @param place - The `.scriv`, and the `.grimspec` that keeps its files.
 * @param words - The words for what stops it.
 * @returns Where the project is now, and what the person should know of.
 * @throws {@link ConvertError} As `planNewFolder`. Where a step failed, and not each step before it
 *   went back, its kind is `notBack`, and its `scriv` is where the `.scriv` is now.
 * @throws `ProjectBusyError` When another process still writes the project after some seconds.
 * @throws What the file system gave, where it refused a step. All is as it was then.
 */
export const moveToNewFolder = (
  at: ConvertFiles,
  place: ProjectPlace,
  words: NewFolderWords,
): Promise<NewFolderPlan> =>
  heldOnDisk([place.scriv, place.grimspec], at.files, async () => {
    const plan = await planNewFolder(at, place, words);
    return await heldOnDisk([plan.scriv, plan.grimspec], at.files, () =>
      moveBy(at, place, words, plan),
    );
  });
