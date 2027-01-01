/** The words that the convert and the export say to a person, which the caller gives in its own language. */

/** Why a convert or an export makes nothing, each in the words of the caller. */
export interface ConvertWords {
  /** Something is at `path` already, by its `name`: neither call ever replaces it. */
  alreadyThere(given: { name: string; path: string }): string;
  /** The project is in a `.grimspec` already. */
  inOne(given: { name: string; path: string }): string;
  /** The `.scriv` is a link that leads to `to`, so a move would take only the link. */
  isLink(given: { name: string; path: string; to: string }): string;
  /** Scrivener has the project open, so it can't move. */
  scrivenerHolds(given: { name: string; path: string }): string;
  /** The `.grimspec` of the project's name tracks other `.scriv` files too, each by its path. */
  tracksOthers(given: { name: string; grimspec: string; others: readonly string[] }): string;
  /** The place of a copy is the project itself, or in it. */
  intoItself(given: { copy: string; name: string; path: string }): string;
  /** The place of a copy is in the project's own `.grimspec`, which holds one project. */
  intoGrimspec(given: { copy: string; grimspec: string }): string;
  /** The `.grimspec` that is to give its files holds `.scriv` folders of its own, by name. */
  holdsProject(given: { grimspec: string; projects: readonly string[] }): string;
  /** A link at `path` leads to no file but `to`, and a copy takes only files. */
  holdsLink(given: { path: string; to: string }): string;
  /** The link at `path` leads out of `folder` to `to`, so a copy would hold a file from outside. */
  linkLeaves(given: { path: string; to: string; folder: string }): string;
  /**
   * `failed` stopped the call, and not each step went back. The `.scriv` is at `path` now.
   */
  notBack(given: { failed: unknown; name: string; path: string }): string;
  /** A warning: the move breaks the link at `path`, which leads out of the project to `to`. */
  linkBreaks(given: { path: string; to: string }): string;
  /** A warning: the project has its copy of `path`, which could not go. */
  staysBehind(given: { path: string }): string;
  /** A warning: another run left `path`, or still works in it, and nothing proves which files it wrote. */
  leftBehind(given: { path: string }): string;
}

/** A convert or an export that made nothing, for a reason of its own and not of the system's. */
export class ConvertError extends Error {
  /**
   * Which reason: the name of its words, that the person stopped the call, or that the `.grimspec` of
   * a project that is to move is in another folder.
   */
  readonly kind: keyof ConvertWords | 'stopped' | 'keptElsewhere';
  /** Where the `.scriv` is now, where the call could not take each step back. */
  readonly scriv: string | undefined;

  /**
   * @param kind - Which reason.
   * @param message - The reason, in the caller's words.
   * @param stuck - What stopped a call that could not go back, and where the `.scriv` is.
   */
  constructor(
    kind: ConvertError['kind'],
    message: string,
    stuck?: { cause: unknown; scriv: string },
  ) {
    super(message, { cause: stuck?.cause });
    this.kind = kind;
    this.scriv = stuck?.scriv;
    this.name = 'ConvertError';
  }
}
