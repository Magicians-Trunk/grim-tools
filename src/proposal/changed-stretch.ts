/** Where two texts differ, as the one stretch of the first that gives way to other text. */
export interface ChangedStretch {
  /** The offset in the first text where the stretch starts. */
  from: number;
  /** The offset in the first text just past the stretch. */
  to: number;
  /** The text of the second that takes the place of the stretch. */
  insert: string;
}

/** Where two texts differ: what stands between `from` and `to` in the first gives way to `insert`. */
export function changedStretch(was: string, now: string): ChangedStretch {
  const shortest = Math.min(was.length, now.length);
  let from = 0;
  while (from < shortest && was[from] === now[from]) {
    from += 1;
  }
  let end = 0;
  while (end < shortest - from && was[was.length - 1 - end] === now[now.length - 1 - end]) {
    end += 1;
  }
  return { from, to: was.length - end, insert: now.slice(from, now.length - end) };
}
