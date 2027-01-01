/**
 * Convert to GrimSpec Project: puts a `.scriv` in a new `.grimspec` beside it, or a copy of it. What
 * a `.grimspec` elsewhere keeps for the `.scriv` goes into the new one, proposals included. The files
 * that it shares with other `.scriv` files are copied, and stay theirs.
 *
 * The new `.grimspec` is made under a name of the run's own, and the `.scriv` moves in one step once
 * all else is there. The old files go last, once their copies are on the disk. Where a step before
 * that fails, each step before it goes back. It takes nothing away that it can't prove it wrote. The
 * same code runs on the desktop's disk and on a browser's folder.
 */
import { heldOnDisk } from 'scriv-tools';
import { ignoreOwnFiles } from '../grimspec/ignored-files.ts';
import { ignoringToo } from '../grimspec/kept-files.ts';
import { isFolder, SCRIV_LIST } from '../grimspec/scriv-list.ts';
import { othersTracked, scrivListText, untrackScriv } from '../grimspec/track-scriv.ts';
import { copyWhole, isSpare, isTaken, pathsUnder, refuseTaken, takeAway } from './convert-files.ts';
import type { ConvertFiles } from './convert-files.ts';
import { ConvertError } from './convert-words.ts';
import { isProvenLeft, provenLeft } from './left-behind.ts';
import { makeRepository } from './own-repository.ts';
import { namesBack, proofOf, takeAwayChecked, takeAwayOwn } from './proof.ts';
import { markName, namesPlaces, newRun, stagedName } from './run-names.ts';
import { StepsBack } from './steps-back.ts';
import { checkConvert, isIgnores, refuseOpen } from './check-convert.ts';
import type { ConvertAsked, ConvertPlan, Taken } from './check-convert.ts';

/** What a convert made. */
export interface Converted {
  /** The `.scriv` in the `.grimspec`. */
  inside: string;
  /** Each path that is gone from its place. */
  removed: string[];
  /** What the person should know of, in the caller's words. */
  warnings: string[];
}

/** One convert as it runs: what it does, what was asked, its own name, and the way back from each step. */
interface Running {
  at: ConvertFiles;
  asked: ConvertAsked;
  plan: ConvertPlan;
  run: string;
  back: StepsBack;
  /** The name of the run's mark in the `.grimspec`, from when it is made until it goes. */
  mark?: string;
}

/**
 * Takes away each folder that a killed convert left, and can be proven to be its own. Its mark counts
 * once the folder is set aside, since another convert can end and take its mark away until then.
 */
async function clearLeft({ at, asked: { root }, plan: { grimspec }, run }: Running) {
  for (const path of [grimspec, ...(await provenLeft(at, grimspec, root))]) {
    if (await isTaken(at, path)) {
      await takeAwayChecked(at, path, run, (now) => isProvenLeft(at, now, root));
    }
  }
}

/** Adds the lines that a `.gitignore` lacks of the one that a convert takes. It keeps its own. */
async function joinIgnores({ at, back }: Running, { from }: Taken, to: string) {
  const [text, other] = [
    await at.files.readFile(to, 'utf8'),
    await at.files.readFile(from, 'utf8'),
  ];
  const joined = ignoringToo(text, other);
  if (joined !== undefined) {
    back.add(async () => {
      await at.changeWhole(to, (now) => (now === joined ? text : undefined));
      if (!(await isTaken(at, from))) {
        // Another convert found the lines here, and took the other file away.
        await at.changeWhole(to, (now) => ignoringToo(now, other));
      }
    });
    await at.changeWhole(to, (now) => ignoringToo(now, other));
  }
}

/**
 * Puts a folder that is whole at its place, where nothing is, and can take it away again. `from` is
 * what it is a copy of, if it is one.
 */
async function giveName(running: Running, staged: string, to: string, from?: string) {
  const { at, asked, run, back } = running;
  const proof = await proofOf(at, staged);
  await refuseTaken(at, to, asked.words);
  let isNamed = at.movesByCopy;
  back.add(async () => {
    if (isNamed) {
      await takeAwayOwn(at, to, { run, proof, from, mark: running.mark });
    }
  });
  await at.files.rename(staged, to);
  isNamed = true;
}

/** Makes the new `.grimspec` whole under a name of the run's own, with its mark, then gives it its name. */
async function makeGrimspec(running: Running) {
  const { at, asked, plan, run, back } = running;
  const { files, paths } = at;
  const { grimspec } = plan;
  const staged = stagedName(grimspec, run);
  await clearLeft(running);
  back.add(() => takeAway(at, staged));
  await files.mkdir(staged);
  if (plan.git) {
    await makeRepository(files, staged);
  }
  for (const taken of plan.takes) {
    const to = paths.join(staged, paths.basename(taken.to));
    if (isIgnores(at, taken) && (await isTaken(at, to))) {
      await joinIgnores(running, taken, to);
    } else {
      await copyWhole(at, taken.from, to, { ...asked, within: plan.beside });
    }
  }
  if (asked.way === 'copy') {
    await copyWhole(at, asked.root, paths.join(staged, paths.basename(asked.root)), asked);
  }
  await ignoreOwnFiles(at, staged);
  running.mark = markName(run);
  await files.writeFile(
    paths.join(staged, running.mark),
    JSON.stringify(await proofOf(at, staged)),
  );
  asked.stop?.throwIfAborted();
  await giveName(running, staged, grimspec);
}

/** Copies a file or a folder that a convert takes into the `.grimspec` that is there. */
async function takeIn(running: Running, taken: Taken) {
  const { at, asked, plan, run, back } = running;
  const { from, to } = taken;
  if (await isTaken(at, to)) {
    if (isIgnores(at, taken)) {
      await joinIgnores(running, taken, to);
    } else if (!(await isSpare(at, from, to))) {
      await refuseTaken(at, to, asked.words);
    }
    return;
  }
  if (await isFolder(at, from)) {
    const staged = stagedName(to, run);
    back.add(() => takeAway(at, staged));
    await copyWhole(at, from, staged, { ...asked, within: plan.beside });
    await giveName(running, staged, to, from);
    return;
  }
  // A rename of a file replaces what is there, so a file gets its own name at once.
  const proof = await proofOf(at, from);
  await copyWhole(at, from, to, { ...asked, within: plan.beside });
  back.add(() => takeAwayOwn(at, to, { run, proof, from }));
}

/** Makes the `.grimspec` that keeps the files of the `.scriv` ready to hold it. */
async function readyGrimspec(running: Running) {
  const { at, asked, plan, run, back } = running;
  const { files, paths } = at;
  const { grimspec, inside } = plan;
  if (plan.git) {
    // A repository that is half made would pass for one, so it gets its place once it is whole.
    const made = paths.join(grimspec, '.git');
    const staged = stagedName(made, run);
    back.add(() => takeAway(at, staged));
    await files.mkdir(staged);
    await makeRepository(files, staged);
    await giveName(running, paths.join(staged, '.git'), made);
    await takeAway(at, staged);
  }
  for (const taken of plan.takes) {
    await takeIn(running, taken);
  }
  if (asked.way === 'copy') {
    const staged = stagedName(inside, run);
    back.add(() => takeAway(at, staged));
    await copyWhole(at, asked.root, staged, asked);
    await giveName(running, staged, inside, asked.root);
  }
  asked.stop?.throwIfAborted();
}

/** Moves the `.scriv` into its `.grimspec`. */
async function moveIn({ at, asked: { root, words }, plan: { inside }, back }: Running) {
  await refuseTaken(at, inside, words);
  await refuseOpen(at, root, words);
  let isMoved = false;
  back.add(async () => {
    if (isMoved) {
      await at.files.rename(inside, root);
    } else if (at.movesByCopy && (await isTaken(at, inside))) {
      if (!(await isSpare(at, inside, root))) {
        throw new Error(`${inside} holds what ${root} does not.`);
      }
      await takeAway(at, inside);
    }
  });
  await at.files.rename(root, inside);
  isMoved = true;
}

/**
 * Takes the run's mark out of its `.grimspec`. From then on, no other convert can prove that the
 * `.grimspec` may go. It stops where another one has its own `.grimspec` there by then.
 */
async function takeMark(running: Running) {
  const { at, asked, plan, mark } = running;
  const path = at.paths.join(plan.grimspec, mark!);
  if (!(await isTaken(at, path))) {
    await refuseTaken(at, plan.grimspec, asked.words);
  }
  await at.files.rm(path);
  delete running.mark;
}

/**
 * Takes the `.scriv` off the list of the `.grimspec` beside it. The list goes back only where it is
 * as this run left it, so what another program wrote there stays.
 */
async function untrack({ at, plan: { beside, roots }, back }: Running) {
  if (beside === undefined) {
    return;
  }
  const list = at.paths.join(beside, SCRIV_LIST);
  const before = await at.files.readFile(list, 'utf8').catch(() => undefined);
  const after = scrivListText(at, beside, await othersTracked(at, beside, roots));
  // No text is a list that went, as one does with no other `.scriv` on it.
  back.add(() => at.changeWhole(list, (now) => (['', after].includes(now) ? before : undefined)));
  await untrackScriv(at, beside, roots);
}

/** Whether the `.grimspec` has all that a file or folder at `from` holds. */
async function hasCopy(at: ConvertFiles, taken: Taken, from: string) {
  if (!isIgnores(at, taken)) {
    return await isSpare(at, from, taken.to);
  }
  const [text, other] = [
    await at.files.readFile(taken.to, 'utf8'),
    await at.files.readFile(from, 'utf8'),
  ];
  return ignoringToo(text, other) === undefined;
}

/** Waits until all that a convert took is on the disk itself. */
async function syncTaken(at: ConvertFiles, { to }: Taken) {
  const files = (await isFolder(at, to))
    ? (await pathsUnder(at, to))
        .filter((each) => !each.isFolder)
        .map(({ path }) => at.paths.join(to, path))
    : [];
  for (const file of files.length > 0 ? files : [to]) {
    await at.sync(file);
  }
}

/** Takes away each folder from `from` up to `top` that holds nothing. */
async function takeEmpty({ files, paths }: ConvertFiles, from: string, top: string) {
  let folder = from;
  while (folder !== top && (await files.readdir(folder)).length === 0) {
    await files.rmdir(folder);
    folder = paths.dirname(folder);
  }
}

/**
 * Takes away what the `.grimspec` beside the `.scriv` kept for it alone, where its copy is on the
 * disk itself and has all of it. Each folder that then holds nothing goes too. The project is whole
 * by now, so what can't go stays.
 *
 * @returns The path of each file and folder that stays.
 */
async function takeOld({ at, plan, run }: Running): Promise<string[]> {
  const stays: string[] = [];
  for (const taken of plan.takes.filter(({ goes }) => goes)) {
    const { from } = taken;
    const isGone = await syncTaken(at, taken)
      .then(() => takeAwayChecked(at, from, run, (now) => hasCopy(at, taken, now)))
      .catch(() => false);
    if (isGone) {
      await takeEmpty(at, at.paths.dirname(from), plan.beside!).catch(() => undefined);
    } else {
      stays.push(from);
    }
  }
  return stays;
}

/** Where the `.scriv` is after a convert that could not go back. */
async function placeNow(at: ConvertFiles, root: string, { grimspec, inside }: ConvertPlan) {
  const name = at.paths.basename(root);
  const places = [root, ...namesBack(at, grimspec).map((each) => at.paths.join(each, name))];
  for (const place of places) {
    if (await isTaken(at, place)) {
      return place;
    }
  }
  // Another convert looks at the .grimspec under a name of its own, and then gives it back.
  return inside;
}

/** Converts a `.scriv` by its plan: what {@link convertScriv} does once the project is its own. */
async function convertBy(
  at: ConvertFiles,
  asked: ConvertAsked,
  plan: ConvertPlan,
): Promise<Converted> {
  const back = new StepsBack();
  const running: Running = { at, asked, plan, back, run: newRun() };
  try {
    await (plan.makes ? makeGrimspec(running) : readyGrimspec(running));
    if (asked.way === 'wrap') {
      await moveIn(running);
    }
    if (plan.makes) {
      await takeMark(running);
    }
    await untrack(running);
  } catch (thrown) {
    const isBack = await back.take();
    const failed = namesPlaces(thrown, running.run);
    if (isBack) {
      throw failed;
    }
    const scriv = await placeNow(at, asked.root, plan);
    const about = { failed, name: at.paths.basename(asked.root), path: scriv };
    throw new ConvertError('notBack', asked.words.notBack(about), { cause: failed, scriv });
  }
  const stays = await takeOld(running);
  return {
    inside: plan.inside,
    removed: plan.leaves.filter((path) => !stays.includes(path)),
    warnings: [...plan.warnings, ...stays.map((path) => asked.words.staysBehind({ path }))],
  };
}

/**
 * Converts a `.scriv` to a GrimSpec project: puts it, or a copy of it, in a `.grimspec` beside it.
 * The `.grimspec` that keeps its files, where it has the name of the `.scriv` and is beside it,
 * holds the `.scriv` from then on.
 *
 * @param at - Where the project is.
 * @param asked - The project, and how to convert it.
 * @returns The `.scriv` in the `.grimspec`, and what the person should know of.
 * @throws {@link ConvertError} As `checkConvert`. Where a step failed, and not each step before it
 *   went back, its kind is `notBack`, and its `scriv` is where the `.scriv` is now.
 * @throws `ProjectBusyError` When another process still writes the project after some seconds.
 * @throws What the file system gave, where it refused a step. All is as it was then.
 */
export const convertScriv = (at: ConvertFiles, asked: ConvertAsked): Promise<Converted> =>
  heldOnDisk([asked.root, asked.beside], at.files, async () => {
    const plan = await checkConvert(at, asked);
    return await heldOnDisk([plan.inside, plan.grimspec], at.files, () =>
      convertBy(at, asked, plan),
    );
  });
