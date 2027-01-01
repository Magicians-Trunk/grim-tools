/** The files of one project, as a yes to its tools holds them: the look at each, and their hashes. */
import { hashOf } from './hash-of.ts';
import { isIn, realPath } from './real-paths.ts';
import { realOf } from './project-reads.ts';
import { Look, trackedFile } from './tool-files.ts';
import type { ProjectCopy } from './project-copy.ts';
import type { ProjectPlaces, RealPlaces } from './tool-files.ts';

/** What finds the files that the runs of a project's tools name. It reads what git tracks once. */
export class ProjectFiles {
  private readonly given: ProjectPlaces;
  private places: Promise<RealPlaces> | undefined;

  /** @param given - The project, and what reads its files. */
  constructor(given: ProjectPlaces) {
    this.given = given;
  }

  private async read(): Promise<RealPlaces> {
    const { roots, project, grimspec, tracked, fileSystem } = this.given;
    return {
      within: await Promise.all(roots.map((root) => realOf(fileSystem, root))),
      scriv: await realOf(fileSystem, project),
      keeper: grimspec === undefined ? undefined : await realOf(fileSystem, grimspec),
      files: (await tracked()).map(trackedFile),
    };
  }

  /** The copy of the project that the run made, if it made one, by its real paths. */
  private async realCopy(): Promise<ProjectCopy | undefined> {
    const { copy, fileSystem } = this.given;
    const copied = copy?.();
    return (
      copied && {
        project: await realOf(fileSystem, copied.project),
        grimspec: await realOf(fileSystem, copied.grimspec),
        output: copied.output && {
          ...copied.output,
          folder: await realOf(fileSystem, copied.output.folder),
          real: await realPath(fileSystem, copied.output.real),
          goesTo: copied.output.goesTo && (await realPath(fileSystem, copied.output.goesTo)),
        },
      }
    );
  }

  /** A look at the files as they are now. */
  async look(): Promise<Look> {
    this.places ??= this.read();
    return new Look(this.given, await this.places, await this.realCopy());
  }

  /** The hash of the file that the disk has at a real path, or none where it has none, or a link. */
  async hashNow(real: string): Promise<string | undefined> {
    const at = await this.placeNow(real);
    return (await this.isOnDisk(at))
      ? await hashOf(await this.given.fileSystem.readFile(at))
      : undefined;
  }

  /** Whether a real path that a yes covers is still a file, and no link, or one that the run copies. */
  async isStill(real: string): Promise<boolean> {
    return (
      this.given.copy?.()?.output?.held.has(real) === true ||
      (await this.given.copiesFrom?.(real)) !== undefined ||
      (await this.isOnDisk(await this.placeNow(real)))
    );
  }

  /** Where a file is now: in the run's output folder, where the run made it. */
  private async placeNow(real: string): Promise<string> {
    const output = (await this.realCopy())?.output;
    const goesTo = output?.goesTo ?? output?.real;
    if (output === undefined || goesTo === undefined || !isIn(goesTo, real)) {
      return real;
    }
    const inside = real.slice(goesTo.length + 1);
    const made = `${output.folder}/${inside}`;
    return !output.files.has(inside) && (await this.isOnDisk(made)) ? made : real;
  }

  /** Whether the disk has a file, and no link, at a real path. */
  private async isOnDisk(real: string): Promise<boolean> {
    const { fileSystem } = this.given;
    try {
      return (await realOf(fileSystem, real)) === real && (await fileSystem.stat(real)).isFile();
    } catch {
      // aislop-ignore-next-line ai-slop/hidden-fallback -- a path that leads to nothing is no file
      return false;
    }
  }

  /** The hash of the content of each of some files, by its real path, or by the path that it goes to. */
  async hashesOf(paths: readonly string[]): Promise<Record<string, string>> {
    const { fileSystem } = this.given;
    const hashes: Record<string, string> = {};
    const look = await this.look();
    for (const at of paths) {
      // One at a time, as a compile can save many files.
      // eslint-disable-next-line no-await-in-loop
      hashes[look.ownPath(await realOf(fileSystem, at))] = await hashOf(
        await fileSystem.readFile(at),
      );
    }
    return hashes;
  }
}
