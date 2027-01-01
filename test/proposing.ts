/** Proposals for tests, as `grim-tools grimspec propose` writes them, kept in a project's proposals. */
import { memoryFiles } from 'scriv-tools';
import { writeIn } from '../src/grimspec/file-steps.ts';
import { inWindow, PROPOSALS } from '../src/grimspec/kept-files.ts';
import type { OpenProject } from '../src/proposal/open-project.ts';
import { blobName, patchFile, writePatch } from '../src/proposal/patch-write.ts';
import { proposalOver, textOver } from '../src/proposal/proposals.ts';
import { openProject } from './open-project.ts';

/** The name of a project's folder, which a patch's paths go through. */
export const folderOf = (dir: string) => dir.split('/').at(-1)!;

/**
 * A patch of what `change` does to a copy of the project, as `grim-tools grimspec propose` writes it, with
 * paths from a repository's root, kept in the project's proposals as `<name>.patch`.
 */
export async function propose(
  open: OpenProject,
  name: string,
  change: (copy: OpenProject) => unknown,
  subject?: string,
  byHand = false,
) {
  const { dir } = open.project;
  const copy = await openProject(memoryFiles(open.files.all()), dir);
  await change(copy);
  const paths = [...new Set([...open.files.all().keys(), ...copy.files.all().keys()])].filter(
    (file) => file.startsWith(`${dir}/`),
  );
  const files = paths.flatMap((file) => {
    const was = open.files.all().get(file);
    const now = copy.files.all().get(file);
    if (was && now && blobName(was) === blobName(now)) {
      return [];
    }
    const made = patchFile(`docs/${folderOf(dir)}/${file.slice(dir.length + 1)}`, was, now);
    if (!byHand) {
      return [made];
    }
    const { wasBlob: _was, nowBlob: _now, ...plain } = made;
    return [plain];
  });
  await writeIn(
    open.files.promises,
    inWindow(dir, `${PROPOSALS}/${name}.patch`),
    writePatch({ ...(subject ? { subject } : {}), files }),
  );
}

/** What a proposal changes over the project as it stands. */
export const compareProposal = async (
  open: OpenProject,
  name: string,
  blobs?: [string, Uint8Array][],
) => (await proposalOver(open, name, blobs)).summary;

/** A document over a proposal: the project's text, the proposal's, and its changes to it. */
export async function proposedDocument(
  open: OpenProject,
  name: string,
  id: string,
  blobs?: [string, Uint8Array][],
) {
  return await textOver(open, id, await proposalOver(open, name, blobs));
}
