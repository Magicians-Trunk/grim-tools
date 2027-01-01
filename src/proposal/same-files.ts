/**
 * Whether files hold what they held: the same files, each with the stamp it had then. A file's
 * stamp changes each time its bytes change, so the same stamps mean the same files.
 */
export function sameFiles(
  was: ReadonlyMap<string, number>,
  now: ReadonlyMap<string, number>,
): boolean {
  return was.size === now.size && [...now].every(([file, stamp]) => was.get(file) === stamp);
}
