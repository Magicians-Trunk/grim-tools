/** Why a project's git gives no repository or no commit, each by a kind that the caller words. */

/** What git can be in the middle of, which a commit would cut into. */
export type GitOperation =
  | 'merging'
  | 'rebasing'
  /** `git am` applies patches. */
  | 'patching'
  | 'cherryPicking'
  | 'reverting'
  | 'bisecting';

/** Which reason stopped it. */
export type GitStop =
  /** The project is in no git repository. */
  | 'noRepository'
  /** The project is in a git repository already. */
  | 'inRepository'
  /** The top of the repository is the project's `.scriv`, where git's rules match no path. */
  | 'projectIsTop'
  /** A file of the rules is a link, which git does not follow. */
  | 'linkedRules'
  /** The Mac has no command line tools of Apple's, which hold its git. */
  | 'noAppleTools'
  /** The computer has no git. */
  | 'noGit'
  /** Git has no name or no email to commit with. */
  | 'noIdentity'
  /** Git could not read the repository. */
  | 'unread'
  /** Git ignores the project, so no commit takes it. */
  | 'ignored'
  /** Files of the repository have a conflict that nobody has resolved. */
  | 'conflicts'
  | GitOperation
  /** The caller stopped the commit. */
  | 'stopped'
  /** Git, or a hook of the repository, refused the commit. */
  | 'refused';

/**
 * What the two sides did to a file in conflict: both changed it, the current side deleted what the
 * other changed, or the other side deleted what the current one changed. In a rebase, the current
 * side is the branch that the person rebases onto, and the other is their own commit.
 */
export type ConflictChange = 'both' | 'currentDeleted' | 'otherDeleted';

/** The pages that have a file in conflict of one kind. */
export interface PagesInConflict {
  /** What the two sides did to the file. */
  change: ConflictChange;
  /** The titles of the pages. */
  titles: readonly string[];
}

/** What stopped a call on a project's git, in English, and by its kind for a caller's own words. */
export class ProjectGitError extends Error {
  /** Which reason. */
  readonly kind: GitStop;
  /** What git and its hooks printed, where they refused, or the files with a conflict or a link. */
  readonly said: string;
  /** The pages with a conflict, whose files hold one side alone with no marks. */
  readonly pages: readonly PagesInConflict[];

  /**
   * @param kind - Which reason.
   * @param message - The reason, in English.
   * @param said - What git and its hooks printed, where they refused, or the files with a conflict or a link.
   * @param pages - The pages with a conflict, by what each side did to their files.
   */
  constructor(kind: GitStop, message: string, said = '', pages: readonly PagesInConflict[] = []) {
    super(message);
    this.kind = kind;
    this.said = said;
    this.pages = pages;
    this.name = 'ProjectGitError';
  }
}
