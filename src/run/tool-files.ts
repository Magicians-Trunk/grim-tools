/**
 * The files in a project that a run of a tool can run, or read as code: the tool itself, and what its
 * arguments and its environment name. A path resolves as the system does it, link by link. What an
 * interpreter runs is not parsed: each file that git tracks and whose name stands in what it is given
 * counts. A script that a counted script starts is not followed.
 */
import * as path from 'pathe';
import picomatch from 'picomatch';
import { LONGEST_NAME_PATTERN, nameMatcher } from 'scriv-tools';
import { argumentsAsRead } from '../graph/post-arguments.ts';
import { apartFiles } from './apart-files.ts';
import type { Found } from './apart-files.ts';
import {
  folded,
  holdsLoaded,
  isDocument,
  isGrimSpecs,
  isInterpreter,
  isScrivKind,
  wordsOf,
} from './file-names.ts';
import { hashOf } from './hash-of.ts';
import { canStart, DRIVE, realOf, slashed } from './project-reads.ts';
import type { ProjectReads } from './project-reads.ts';
import { isIn } from './real-paths.ts';
import { scriptsIn } from '../grimspec/kept-scripts.ts';
import { scriptsKeptIn, scriptsNamedIn } from './named-scripts.ts';
import type { CommittedReader } from './output-files.ts';
import type { ProjectCopy } from './project-copy.ts';
import type { ToolCall } from './tools.ts';

/** The project that the files are in. */
export interface ProjectPlaces {
  /** The folders that hold the project: its `.grimspec`, its `.scriv`, and their git work trees. */
  roots: readonly string[];
  /** The project's `.scriv`. */
  project: string;
  /** The folder that keeps the project's own files and its formats' scripts, if one does. */
  grimspec?: string | undefined;
  /** The copies that the tools get in place of the `.scriv` and the `.grimspec`, once there are some. */
  copy?: () => ProjectCopy | undefined;
  /** The full path of each file that git tracks around the project, or of each in it without git. */
  tracked: () => Promise<readonly string[]>;
  /** Finds and reads the files that the tools run. */
  fileSystem: ProjectReads;
  /**
   * Reads a file as the last commit has it, for a run whose copies come from there. With none, they come
   * from the disk.
   */
  copiesFrom?: CommittedReader | undefined;
}

/** A file in the project that a run of a tool names. */
export interface NamedFile {
  /** Its path as the run names it. */
  named: string;
  /** Its real path. For a file of the copy of the project, that of the file it is a copy of. */
  real: string;
  /** The hash of its content. */
  hash: string;
  /** It is the tool, or the first file that an interpreter takes, so the run runs it. */
  first: boolean;
  /** It is a compile format's script that the `.grimspec` keeps, so the run runs it. */
  ofFormat: boolean;
}

/** Where a path leads, as the system resolves it. */
interface Walked {
  /** Its real path. */
  real: string;
  /** The path is in the project, or a link on the way to it is. */
  inProject: boolean;
  kind: 'file' | 'folder' | 'other';
}

/** A tracked file, with its names as a text is searched for them. */
interface TrackedFile {
  at: string;
  name: string;
  stem: string;
  folder: string;
}

/** The project by its real paths, and what git tracks around it. */
export interface RealPlaces {
  within: string[];
  scriv: string;
  /** The `.grimspec` that keeps the project's files. */
  keeper: string | undefined;
  files: TrackedFile[];
}

/** A run of a tool, as far as a look at its files goes. */
export interface LookedAt extends Pick<ToolCall, 'program' | 'args' | 'place'> {
  /**
   * For a planned run on copies, which `place` puts in the real output folder: the folder that the run
   * works in. A file that the run made there stands for the real one, as the tool gets it.
   */
  worksIn?: string | undefined;
}

export function trackedFile(at: string): TrackedFile {
  const { base, name, dir } = path.parse(at);
  return { at, name: folded(base), stem: folded(name), folder: folded(path.basename(dir)) };
}

/** One look at the files of the project, as they are then. What it needs twice, it reads once. */
export class Look {
  private readonly walks = new Map<string, Promise<Walked | undefined>>();
  private readonly hashes = new Map<string, Promise<string>>();
  private readonly fileSystem: ProjectReads;
  private readonly places: RealPlaces;
  /** The real paths of the copies of the project's files, where there are some. */
  private readonly copy: ProjectCopy | undefined;
  private readonly copiesFrom: CommittedReader | undefined;

  constructor(
    { fileSystem, copiesFrom }: Pick<ProjectPlaces, 'fileSystem' | 'copiesFrom'>,
    places: RealPlaces,
    copy: ProjectCopy | undefined,
  ) {
    this.fileSystem = fileSystem;
    this.copiesFrom = copiesFrom;
    this.places = places;
    this.copy = copy;
  }

  /**
   * Whether a file is in the project. A copy is where the file that it is a copy of is. A file that the
   * run makes for itself alone is where the run works.
   */
  private inProject(at: string): boolean {
    const isOwn = this.copy?.output?.goesTo === undefined && this.isMadeInRun(at);
    const own = isOwn ? at : this.ownPath(at);
    return this.places.within.some((root) => isIn(root, own));
  }

  /** Whether the run made a file in its output folder, so the file is no copy. */
  private isMadeInRun(at: string): boolean {
    const output = this.copy?.output;
    return (
      output !== undefined &&
      isIn(output.folder, at) &&
      !output.files.has(at.slice(output.folder.length + 1))
    );
  }

  /**
   * The file that a copy is a copy of, or the file itself where it is no copy. A file that the run
   * made is the one in the folder that it goes to, or else in the real output folder.
   */
  ownPath(real: string): string {
    const { copy, places } = this;
    if (copy?.output !== undefined && isIn(copy.output.folder, real)) {
      const { files, folder, real: output, goesTo = output } = copy.output;
      const inside = real.slice(folder.length + 1);
      return files.get(inside) ?? `${goesTo}/${inside}`;
    }
    if (copy !== undefined && isIn(copy.project, real)) {
      return `${places.scriv}${real.slice(copy.project.length)}`;
    }
    return copy !== undefined && isIn(copy.grimspec, real)
      ? `${places.keeper}${real.slice(copy.grimspec.length)}`
      : real;
  }

  /** Whether a file of the project is a format's script that the `.grimspec` keeps. */
  private isScript(own: string): boolean {
    const { keeper } = this.places;
    return keeper !== undefined && isIn(scriptsIn(keeper), own);
  }

  /** Follows a path one name at a time, so that `..` leaves the folder that a link leads to. */
  private async walk(from: string, text: string): Promise<Walked | undefined> {
    const full = slashed(text);
    const rooted = path.isAbsolute(full);
    const { root } = path.parse(full);
    const start = rooted ? root : from;
    const parts = DRIVE.test(start) ? /[\\/]/ : '/';
    let passed = false;
    try {
      let at = await realOf(this.fileSystem, start);
      for (const name of full.slice(rooted ? root.length : 0).split(parts)) {
        if (name === '..') {
          at = path.dirname(at);
        } else if (name !== '' && name !== '.') {
          const next = at.endsWith('/') ? `${at}${name}` : `${at}/${name}`;
          // Each name leads on from where the one before it led.
          // eslint-disable-next-line no-await-in-loop
          at = await realOf(this.fileSystem, next);
          passed ||= at !== next && this.inProject(next);
        }
      }
      const found = await this.fileSystem.stat(at);
      const kind = found.isFile() ? 'file' : found.isDirectory() ? 'folder' : 'other';
      return { real: at, inProject: passed || this.inProject(at), kind };
    } catch {
      // aislop-ignore-next-line ai-slop/hidden-fallback -- a word that leads to nothing names no file
      return undefined;
    }
  }

  private walked(from: string, text: string): Promise<Walked | undefined> {
    const key = `${from}\0${text}`;
    const found = this.walks.get(key) ?? this.walk(from, text);
    this.walks.set(key, found);
    return found;
  }

  private hashAt(real: string): Promise<string> {
    const hash = this.hashes.get(real) ?? this.fileSystem.readFile(real).then(hashOf);
    this.hashes.set(real, hash);
    return hash;
  }

  /** The hash of a real file as the last commit has it, where the run copies it from there. */
  private async committedHash(real: string): Promise<string | undefined> {
    const { scriv, keeper } = this.places;
    const copied = [scriv, keeper, this.copy?.output?.real];
    if (!copied.some((folder) => folder !== undefined && isIn(folder, real))) {
      return undefined;
    }
    const bytes = await this.copiesFrom?.(real);
    return bytes && (await hashOf(bytes));
  }

  /**
   * The hash of a file that a yes has to cover. A tool with a yes can change the copy of the project,
   * so a file there counts as the one that it is a copy of, and a new one needs no yes. A script that
   * an interpreter runs counts by its own content, wherever it is. So does a file that the run made. A
   * file of the output folder counts by what its copy holds, before the run makes the copy too.
   */
  private async hashToAllow(at: string, runs: boolean): Promise<string | undefined> {
    const real = this.ownPath(at);
    if (this.isMadeInRun(at) || (real !== at && runs)) {
      return await this.hashAt(at);
    }
    const held = this.copy?.output?.held.get(real);
    if (held !== undefined) {
      return await hashOf(held);
    }
    const committed = await this.committedHash(real);
    if (committed !== undefined || real === at) {
      return committed ?? (await this.hashAt(at));
    }
    return (await this.walked('/', real))?.kind === 'file' ? await this.hashAt(real) : undefined;
  }

  /** Whether a file is one that Scrivener or GrimSpec writes for the project, by its place. */
  private isWritten(at: string): boolean {
    const { scriv, keeper } = this.places;
    const real = this.ownPath(at);
    if (isIn(scriv, real)) {
      return isScrivKind(real);
    }
    return keeper !== undefined && isIn(keeper, real) && isGrimSpecs(path.relative(keeper, real));
  }

  /** These files, with no document of the project, unless the system could start it. */
  private async withoutDocuments(paths: Iterable<string>): Promise<string[]> {
    const counted: string[] = [];
    for (const at of paths) {
      // One at a time, so that a large project does not open all its files at once.
      // eslint-disable-next-line no-await-in-loop
      if (!this.isWritten(at) || (await canStart(this.fileSystem, at).catch(() => false))) {
        counted.push(at);
      }
    }
    return counted;
  }

  /** The full path of each file in a folder, and of each tracked file under it. */
  private async filesIn(folder: string): Promise<string[]> {
    const entries = await this.fileSystem.readdir(folder, { withFileTypes: true });
    const own = entries
      .filter((entry) => !entry.isDirectory())
      .map(({ name }) => `${folder}/${name}`);
    const under = this.places.files.filter(({ at }) => isIn(folder, at)).map(({ at }) => at);
    return await this.withoutDocuments(new Set([...own, ...under]));
  }

  /** The files that a name pattern matches, from a folder. A longer word than a pattern can be names no file. */
  private async matching(from: string, word: string): Promise<string[]> {
    if (word.length > LONGEST_NAME_PATTERN) {
      return [];
    }
    const { isGlob, base, glob } = picomatch.scan(word);
    const folder = isGlob ? await this.walked(from, base === '' ? '.' : base) : undefined;
    if (folder?.kind !== 'folder' || !folder.inProject) {
      return [];
    }
    const matches = nameMatcher([glob], { dot: true });
    const files = await this.filesIn(folder.real);
    return files.filter((at) => matches(at.slice(folder.real.length + 1)));
  }

  /**
   * The tracked files whose name stands in a text, or whose name with no ending is a word of it. A
   * document of the project counts where its folder stands there too.
   */
  private async namesIn(text: string, known: readonly string[]): Promise<string[]> {
    const whole = folded(text);
    const rest = known.reduce((left, place) => left.replaceAll(folded(place), ''), whole);
    const held = this.places.files.filter(
      ({ at, name, stem }) => whole.includes(name) || holdsLoaded(rest, stem, at),
    );
    const both = held.filter(({ name, folder }) => whole.includes(name) && whole.includes(folder));
    const others = held.filter((file) => !both.includes(file)).map(({ at }) => at);
    return [...both.map(({ at }) => at), ...(await this.withoutDocuments(others))];
  }

  /** The files that an interpreter can run by a word that is no file: a folder's, or a pattern's. */
  private async behind(
    from: string,
    word: string,
    found: Walked | undefined,
  ): Promise<readonly string[]> {
    if (found?.kind === 'folder') {
      return found.inProject ? await this.filesIn(found.real) : [];
    }
    return await this.matching(from, word);
  }

  /** Where a word of a run leads. A file that a planned run made stands for the real one. */
  private async leadsTo({ place, worksIn }: LookedAt, word: string): Promise<Walked | undefined> {
    const made = worksIn === undefined ? undefined : await this.walked(worksIn, word);
    return made?.kind === 'file' && this.isMadeInRun(made.real)
      ? made
      : await this.walked(place.folder, word);
  }

  /**
   * The files behind a word of a run that is no file. For a planned run on copies, those that the run
   * made come with the real ones, and each stands for the real one that it goes over.
   */
  private async allBehind(
    { place, worksIn }: LookedAt,
    word: string,
    found: Walked | undefined,
  ): Promise<readonly string[]> {
    const real = await this.behind(place.folder, word, found);
    if (worksIn === undefined) {
      return real;
    }
    const made = await this.behind(worksIn, word, await this.walked(worksIn, word));
    const output = this.copy!.output!;
    const over = new Set(made.map((at) => `${output.real}/${path.relative(output.folder, at)}`));
    return [...made, ...real.filter((at) => !over.has(at))];
  }

  /**
   * The files in the project that one run of a tool names, in order.
   *
   * @param run - The run, as the system gets it.
   * @param known - The places of the compile, whose own names name no script.
   */
  async namedBy(run: LookedAt, known: readonly string[]): Promise<NamedFile[]> {
    const { folder: from, environment } = run.place;
    const found = new Map<string, NamedFile>();
    const led = new Set<string>();
    const add = async (named: string, at: string, runs: boolean, how: Found = 'led') => {
      const own = this.ownPath(at);
      // By its real path, a file behind a link is the same file in each run, with a copy or without.
      const real = own === at ? at : await realOf(this.fileSystem, own).catch(() => own);
      const ofFormat = how === 'script' || this.isScript(own);
      const first = runs || ofFormat;
      const isMade = this.isMadeInRun(at);
      const key = isMade ? at : real;
      if (!isMade && how !== 'named') {
        led.add(real);
      }
      const before = found.get(key);
      if (before?.first) {
        return;
      }
      const hash = await this.hashToAllow(at, first);
      if (hash !== undefined) {
        found.set(key, { named: before?.named ?? named, real, hash, first, ofFormat });
      }
    };
    const addAll = async (paths: readonly string[], how?: Found) => {
      for (const at of paths) {
        // One at a time, so that a large folder does not open all its files at once.
        // eslint-disable-next-line no-await-in-loop
        const file = await this.walked(from, at);
        if (file?.kind === 'file') {
          // eslint-disable-next-line no-await-in-loop
          await add(at, file.real, false, how);
        }
      }
    };
    const tool = await this.leadsTo(run, run.program);
    const own = tool?.kind === 'file' && tool.inProject;
    if (own) {
      await add(run.program, tool.real, true);
    }
    const interprets = own || isInterpreter(run.program) || isInterpreter(tool?.real ?? '');
    let first = interprets;
    const args = argumentsAsRead(run.args);
    const texts = [...args, ...Object.values(environment)];
    const scripts = await scriptsKeptIn(this.fileSystem, this.copy?.grimspec ?? this.places.keeper);
    for (const [at, text] of texts.entries()) {
      for (const word of wordsOf(text)) {
        // In order, as only the first file is the one that the interpreter runs.
        // eslint-disable-next-line no-await-in-loop
        const file = await this.leadsTo(run, word);
        if (file?.kind === 'file') {
          const runs = first && at < args.length && !isInterpreter(word);
          first &&= !runs;
          if (file.inProject && (interprets || !isDocument(file.real))) {
            // eslint-disable-next-line no-await-in-loop
            await add(word, file.real, runs);
          }
        } else if (interprets) {
          // eslint-disable-next-line no-await-in-loop
          await addAll(await this.allBehind(run, word, file));
        }
      }
      // eslint-disable-next-line no-await-in-loop
      await addAll(scriptsNamedIn(scripts, text), 'script');
      if (interprets) {
        // eslint-disable-next-line no-await-in-loop
        await addAll(await this.namesIn(text, known), 'named');
      }
    }
    return apartFiles(found, led, (at) => this.isMadeInRun(at));
  }
}
