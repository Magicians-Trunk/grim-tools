/**
 * What the name of a file or a program says, for the look at what a tool runs: which programs run
 * what their arguments name, which files are documents, and which words of a text can name a file.
 */
import * as path from 'pathe';
import { isKeptInGrimSpec, PROPOSALS_FOLDER } from '../grimspec/grimspec-format.ts';
import {
  GRIMSPEC_IGNORES,
  POST_OUTPUT_FOLDER,
  PREVIEW_FOLDER,
  UNCOMPILE_FOLDER,
  VIEWS_FOLDER,
} from '../grimspec/kept-files.ts';

/** The programs that run a file, a command or a text that their arguments name. */
const INTERPRETERS = new Set(
  `sh bash zsh dash ash ksh mksh csh tcsh fish nu elvish xonsh pwsh powershell cmd busybox toybox
  env nice nohup xargs time timeout gtimeout stdbuf sudo doas su setsid caffeinate arch xcrun script
  expect parallel watch find open command exec
  node nodejs deno bun tsx npm npx pnpm yarn vp vpx corepack
  python pythonw pypy ipython uv uvx pip pipx poetry conda ruby irb bundle rake gem perl php lua luajit
  texlua r rscript julia osascript awk gawk mawk nawk sed ed ex vi vim nvim emacs tclsh wish
  java javac jshell groovy kotlin scala clojure clj bb swift swiftc go cargo rustc dotnet csi
  make gmake cmake ctest ninja just task ant mvn gradle bazel meson scons
  elixir erl escript iex racket guile sbcl scheme chez ghci runghc runhaskell stack ocaml octave
  sqlite3 psql mysql gdb lldb dtrace git docker podman ssh`.split(/\s+/),
);

/** The version, or the ending of a program on Windows, at the end of an interpreter's name. */
const NAME_END = /(?:[\d.-]+|\.exe)+$/;

/** The kinds of file that a tool writes or takes as a document, and never runs by its ending. */
const DOCUMENTS = new Set(
  '.pdf .docx .doc .odt .rtf .epub .html .htm .xhtml .md .markdown .mmd .txt .tex .css .csv .png .jpg .jpeg .gif .svg .webp .tif .tiff .zip'.split(
    ' ',
  ),
);

/** The kinds of file that Scrivener keeps in a `.scriv`, beside the documents. */
const SCRIV_KINDS = new Set(
  '.scrivx .xml .checksum .styles .comments .links .lock .indexes .plist .scrformat'.split(' '),
);

/** The kinds of file that an interpreter can load by a name with no ending. */
const LOADED_BY_STEM = new Set(
  `.py .pyc .pyw .so .dylib .dll .js .mjs .cjs .jsx .ts .mts .cts .tsx .json .node .rb .pl .pm .php
  .lua .r .jl .sh .bash .zsh .fish .ps1 .psm1 .bat .cmd .com .exe .mk .java .class .jar .kts .groovy
  .gradle .scala .clj .cljc .ex .exs .erl .beam .hs .ml .scm .rkt .lisp .el .elc .vim .tcl .awk .sed
  .go .rs .swift .scpt .applescript .csx .sql`.split(/\s+/),
);

/** The folders of a `.grimspec` that hold what GrimSpec and its compile write. */
const WRITTEN_FOLDERS: readonly string[] = [PREVIEW_FOLDER, VIEWS_FOLDER, UNCOMPILE_FOLDER];

/** The start of the name of each record of a save under way. */
const JOURNAL = 'grimspec.save-journal.';

/** The characters that part one word of an argument or a command line from the next. */
const WORD_ENDS = /[\s'"`=,;:|&()<>]+/;

/** A text in quotes of a command line, which can hold spaces. */
const QUOTED = /'([^']*)'|"([^"]*)"/g;

/** The start of a word before its path: an option of one letter, or the mark of a list file. */
const BEFORE_PATH = /^(?:-[A-Za-z]|@)/;

/** A character that a name goes on with. */
const NAME_GOES_ON = /[\p{L}\p{N}_-]/u;

/** A letter alone, as the option before a name, such as the `f` of `-fbuild`. */
const OPTION_BEFORE = /(?:^|[^\p{L}\p{N}_-])-\p{L}$/u;

/** The length of such an option, with the character before it. */
const OPTION_LENGTH = 3;

/** A text as a disk that ignores letter case compares it. */
export const folded = (text: string) => text.normalize('NFC').toLowerCase();

const kindOf = (at: string) => path.extname(at).toLowerCase();

export const isDocument = (at: string) => DOCUMENTS.has(kindOf(at));

/** Whether a program runs what its arguments name, by its own name. */
export function isInterpreter(program: string): boolean {
  const name = path.basename(program).toLowerCase();
  return INTERPRETERS.has(name) || INTERPRETERS.has(name.replace(NAME_END, ''));
}

/** Whether a file is of Scrivener's own format, by its kind. */
export const isScrivKind = (at: string) => isDocument(at) || SCRIV_KINDS.has(kindOf(at));

/** Whether a file, by its path in a `.grimspec`, is one that GrimSpec itself writes. */
export function isGrimSpecs(file: string): boolean {
  const [top] = file.split('/');
  if (top === PROPOSALS_FOLDER || !file.includes('/')) {
    return (
      file === GRIMSPEC_IGNORES ||
      file.startsWith(JOURNAL) ||
      (isKeptInGrimSpec(file) && ['.patch', '.json'].includes(kindOf(file)))
    );
  }
  return top === POST_OUTPUT_FOLDER || (WRITTEN_FOLDERS.includes(top!) && isWrittenKind(file));
}

/** Whether a file in a folder that GrimSpec writes is a document, or one of its own files. */
const isWrittenKind = (file: string) => isScrivKind(file) || isKeptInGrimSpec(path.basename(file));

/** A character that a file's name goes on with, its ending too. */
const FILE_GOES_ON = /[\p{L}\p{N}_.-]/u;

/** Whether a text holds a file's name, and not the start of a longer one. */
export function holdsName(text: string, name: string): boolean {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    if (!FILE_GOES_ON.test(text[at + name.length] ?? '')) {
      return true;
    }
  }
  return false;
}

/** Whether a text holds a name with no ending as a word of its own, or straight after an option. */
function holdsStem(text: string, stem: string): boolean {
  for (let at = text.indexOf(stem); at !== -1; at = text.indexOf(stem, at + 1)) {
    const before = text.slice(0, at);
    const goesOn =
      NAME_GOES_ON.test(before.slice(-1)) && !OPTION_BEFORE.test(before.slice(-OPTION_LENGTH));
    if (!goesOn && !NAME_GOES_ON.test(text[at + stem.length] ?? '')) {
      return true;
    }
  }
  return false;
}

/** Each word of a text that can be a path: the text itself, what it quotes, and each of its words. */
export function wordsOf(text: string): string[] {
  const quoted = [...text.matchAll(QUOTED)].map(([, one, two]) => one ?? two!);
  // A dot of its own in a command line is the shell's own command, not the folder.
  const parts = text.split(WORD_ENDS).filter((word) => word !== '.');
  const words = [text, ...quoted, ...parts].flatMap((word) => [
    word,
    word.replace(BEFORE_PATH, ''),
  ]);
  return [...new Set(words)].filter((word) => word !== '');
}

/** Whether a word of a text is the name of a file with no ending, where a program can load it so. */
export const holdsLoaded = (text: string, stem: string, at: string) =>
  LOADED_BY_STEM.has(kindOf(at)) && holdsStem(text, stem);
