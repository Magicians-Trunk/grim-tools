/**
 * Made-up documents, each with a proposal over it and some typing in the proposal's text. Every word
 * is there once, so a check can tell where each word of the project's file came from.
 */

/** A paragraph of the proposal, or of the text as typed, with what it came from. */
interface Came {
  words: string[];
  /** The project's paragraphs that it is of, by their places. None for one that the proposal adds. */
  of: number[];
  /** Whether the proposal moved it. */
  moved?: boolean;
  /** The proposal's paragraphs that it is of, in the text as typed. */
  from: number[];
  touched: boolean;
}

/** A made-up case: the project's text, the proposal's, and the proposal's as the person typed in it. */
export interface TypingCase {
  ours: string[];
  proposed: string[];
  typed: string[];
  /** What each step of the proposal and of the typing is, to name a case that fails. */
  steps: string[];
  /** Which of the project's paragraphs, or parts of them, the person typed in. */
  reached: Set<number>;
  /** The words that the proposal adds in paragraphs that the person did not type in. */
  waiting: Set<string>;
  /** The words that the person typed. */
  mine: Set<string>;
  /** The words that the person took out of the proposal's text. */
  cut: Set<string>;
  /** Whether the proposal moved a paragraph. */
  moves: boolean;
}

/** The multiplier and the shifts of the mulberry32 generator. */
const [STEP, FIRST, SECOND, THIRD, RANGE] = [0x6d2b79f5, 15, 7, 14, 2 ** 32];

/** Numbers from 0 up to 1 that a seed gives, always the same. */
export function numbersFrom(seed: number) {
  let state = seed;
  return () => {
    state = Math.trunc(state + STEP);
    let mixed = Math.imul(state ^ (state >>> FIRST), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> SECOND), mixed | 61);
    return ((mixed ^ (mixed >>> THIRD)) >>> 0) / RANGE;
  };
}

type Numbers = ReturnType<typeof numbersFrom>;

/** The choices that a seed makes, and new words, each one once. */
function maker(numbers: Numbers) {
  let made = 0;
  const below = (limit: number) => Math.floor(numbers() * limit);
  const word = (of: string) => `${of}${(made += 1)}`;
  return {
    below,
    word,
    words: (of: string, count: number) => Array.from({ length: count }, () => word(of)),
    one: <T>(list: readonly T[]) => list[below(list.length)]!,
  };
}

type Maker = ReturnType<typeof maker>;

const LEAST_WORDS = 4;
const MORE_WORDS = 5;
const PROPOSING = ['add', 'change', 'grow', 'remove', 'move', 'split', 'join'] as const;

/** Makes a proposal of two to five steps in a row over some paragraphs. */
function proposing(make: Maker, ours: string[][], steps: string[]): Came[] {
  const came = ours.map((words, at): Came => ({ words, of: [at], from: [], touched: false }));
  let at = make.below(2);
  for (let left = 2 + make.below(4); left > 0; left -= 1) {
    const kind = make.one(PROPOSING);
    const here = came[at];
    const next = came[at + 1];
    const isText = here !== undefined && here.words.length >= LEAST_WORDS;
    steps.push(`${kind} ${at}`);
    if (kind === 'add' || !here) {
      came.splice(at, 0, {
        words: make.words('new', LEAST_WORDS),
        of: [],
        from: [],
        touched: false,
      });
      at += 1;
    } else if (kind === 'change' && isText) {
      const place = make.below(here.words.length);
      came[at] = { ...here, words: here.words.with(place, make.word('new')) };
      at += 1;
    } else if (kind === 'grow' && isText) {
      came[at] = { ...here, words: here.words.toSpliced(here.words.length, 0, make.word('new')) };
      at += 1;
    } else if (kind === 'remove') {
      came.splice(at, 1);
    } else if (kind === 'move' && next) {
      came.splice(at, 1);
      came.splice(at + 1 + make.below(came.length - at), 0, { ...here, moved: true });
      at += 1;
    } else if (kind === 'split' && isText) {
      const cut = 1 + make.below(here.words.length - 1);
      came.splice(
        at,
        1,
        { ...here, words: here.words.slice(0, cut) },
        { ...here, words: here.words.slice(cut) },
      );
      at += 2;
    } else if (kind === 'join' && next && isText && next.words.length > 0) {
      came.splice(at, 2, {
        ...here,
        words: [...here.words, ...next.words],
        of: [...here.of, ...next.of],
        moved: here.moved === true || next.moved === true,
      });
      at += 1;
    } else {
      at += 1;
    }
  }
  return came.map((each, place) => ({ ...each, from: [place] }));
}

const TYPING = ['word', 'word', 'word', 'return', 'backspace', 'paste', 'select', 'cut'] as const;

/** Types in the proposal's text: one to three steps, each at a place of its own. */
function typing(make: Maker, proposed: Came[], steps: string[]): Came[] {
  const came = [...proposed];
  const inside = (words: string[]) => make.one([0, Math.floor(words.length / 2), words.length]);
  for (let left = 1 + make.below(3); left > 0 && came.length > 0; left -= 1) {
    const kind = make.one(TYPING);
    const at = make.below(came.length);
    const here = came[at]!;
    const place = inside(here.words);
    const [before, after] = [here.words.slice(0, place), here.words.slice(place)];
    steps.push(`${kind} in ${at} at ${place}`);
    const touched = { ...here, touched: true };
    const next = came[at + 1];
    const joined = next && {
      ...touched,
      of: [...here.of, ...next.of],
      from: [...here.from, ...next.from],
      moved: here.moved === true || next.moved === true,
    };
    if (kind === 'word') {
      came[at] = { ...touched, words: [...before, make.word('mine'), ...after] };
    } else if (kind === 'return') {
      came.splice(
        at,
        1,
        { ...touched, words: before },
        { ...touched, words: [make.word('mine'), ...after] },
      );
    } else if (kind === 'backspace' && joined) {
      came.splice(at, 2, { ...joined, words: [...here.words, ...next.words] });
    } else if (kind === 'paste') {
      came.splice(
        at,
        1,
        { ...touched, words: [...before, make.word('mine')] },
        { ...touched, words: make.words('mine', 2) },
        { ...touched, words: [make.word('mine'), ...after] },
      );
    } else if (kind === 'select' && joined) {
      came.splice(at, 2, {
        ...joined,
        words: [...before, make.word('mine'), ...next.words.slice(inside(next.words))],
      });
    } else {
      came.splice(at, 1);
    }
  }
  return came;
}

const textOf = (words: string[]) => words.join(' ');
export const wordsIn = (texts: string[]) =>
  texts.flatMap((text) => text.split(/\s+/u).filter(Boolean));

/** A made-up case, from the numbers of a seed. */
export function typingCase(numbers: Numbers): TypingCase {
  const make = maker(numbers);
  const steps: string[] = [];
  const ours = Array.from({ length: 3 + make.below(4) }, () =>
    make.below(6) === 0 ? [] : make.words('old', LEAST_WORDS + make.below(MORE_WORDS)),
  );
  const proposed = proposing(make, ours, steps);
  const typed = typing(make, proposed, steps);
  const whole = new Set(typed.filter(({ touched }) => !touched).flatMap(({ from }) => from));
  const reached = proposed.filter((_, at) => !whole.has(at));
  const inTyped = new Set(typed.flatMap(({ words }) => words));
  const inOurs = new Set(ours.flat());
  // The file does not hold a blank paragraph at the end, so each text ends with one that has words.
  const end = textOf(make.words('end', LEAST_WORDS));
  return {
    ours: [...ours.map(textOf), end],
    proposed: [...proposed.map(({ words }) => textOf(words)), end],
    typed: [...typed.map(({ words }) => textOf(words)), end],
    steps,
    reached: new Set(reached.flatMap(({ of }) => of)),
    waiting: new Set(
      proposed
        .filter((_, at) => whole.has(at))
        .flatMap(({ words }) => words.filter((word) => !inOurs.has(word))),
    ),
    mine: new Set([...inTyped].filter((word) => word.startsWith('mine'))),
    cut: new Set(proposed.flatMap(({ words }) => words.filter((word) => !inTyped.has(word)))),
    moves: proposed.some(({ moved }) => moved),
  };
}

/** What is wrong with the file of a case once the person typed, as the first reason found. */
export function faultIn(made: TypingCase, file: string[]): string | undefined {
  const { ours, proposed, reached, waiting, mine, cut } = made;
  const held = wordsIn(file);
  const count = (word: string) => held.filter((each) => each === word).length;
  const proposedWords = new Set(wordsIn(proposed));
  for (const [at, text] of ours.entries()) {
    if (!reached.has(at) && text !== '' && !file.includes(text)) {
      return `paragraph ${at} of the project is not as it was`;
    }
    // In a paragraph that the person typed in, the words that the proposal takes out go.
    const lost = wordsIn([text]).find(
      (word) => count(word) === 0 && !cut.has(word) && proposedWords.has(word),
    );
    if (lost) {
      return `the project's word ${lost} went`;
    }
    const twice = wordsIn([text]).find((word) => count(word) > 1);
    if (twice) {
      return `the project's word ${twice} is there twice`;
    }
  }
  const early = held.find((word) => waiting.has(word));
  if (early) {
    return `the proposal's word ${early} went in`;
  }
  const missing = [...mine].find((word) => count(word) !== 1);
  if (missing) {
    return `the typed word ${missing} is there ${count(missing)} times`;
  }
  const kept = ours.filter((_, at) => !reached.has(at) && ours[at] !== '');
  const order = file.filter((text) => kept.includes(text));
  return String([...new Set(order)]) === String(kept)
    ? undefined
    : "the project's paragraphs changed places";
}
