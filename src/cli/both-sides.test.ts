import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { readForEditing, readModel, openProject, readParagraphs } from 'scriv-tools';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import { disk } from '@magicians/filesystem/disk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { answered, ran, wrong } from '../../test/cli-streams.ts';
import { newFolder, outsideRepo, writeFiles, writeProject } from '../../test/disk-project.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** The RTF of a page with these paragraphs. */
const rtf = (paragraphs: readonly string[]) => `{\\rtf1\\ansi ${paragraphs.join('\\par\n')}}`;

const PAGE = ['One.', 'Two.', 'Three.'];

/** A project whose page `intro.md` a compile wrote to a folder that its Ingest stage takes in. */
async function compiled({ isInGit = false, hasRules = true } = {}) {
  const top = newFolder();
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const docs = path.join(top, 'docs');
  const page = (...paragraphs: string[]) =>
    writeFiles([[path.join(scriv, 'Files/Data/INTRO/content.rtf'), rtf(paragraphs)]]);
  page(...PAGE);
  const plain = await scrivenerGraph(await readModel(scriv));
  const graph = hasRules ? withIngestSettings(plain, { rules: {} }) : plain;
  fs.writeFileSync(path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph));
  const compile = () => ran('project', 'compile', scriv, '-o', docs);
  expect((await compile()).exit).toBe(EXIT.done);
  if (isInGit) {
    await initRepo(top);
    const all = fs
      .readdirSync(top, { recursive: true, encoding: 'utf8' })
      .filter((each) => !each.startsWith('.git') && !each.endsWith(WRITTEN_FILES))
      .filter((each) => fs.statSync(path.join(top, each)).isFile());
    await stage(top, ...all);
    await commitFiles(top, {}, 'All of it');
  }
  const file = path.join(docs, 'intro.md');
  /** Changes words of the file. */
  function edits(from: string, to: string) {
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain(from);
    fs.writeFileSync(file, text.replace(from, to));
  }
  /** The paragraphs of the page in the project. */
  async function words() {
    const { project, documents } = await readForEditing(await openProject(scriv));
    const document = await documents.promises.text('INTRO');
    return readParagraphs(project, document)
      .map(({ text }) => text.map((piece) => piece.text).join(''))
      .filter((text) => text !== '');
  }
  const line = ['item', 'ingest', grimspec, 'id:PART', docs];
  return {
    compile,
    uncompiles: ['project', 'uncompile', grimspec, '-o', docs, '--no-input'],
    page,
    edits,
    words,
    line,
    scriv,
    docs,
    file,
    record: path.join(grimspec, WRITTEN_FILES),
  };
}

type Made = Awaited<ReturnType<typeof compiled>>;

const PULLED = ['One.', 'Deux.', 'Three.'];

/** The ID of the place that the command names. */
const idIn = (stderr: string) => /--side (\w+)=project/.exec(stderr)![1]!;

describe('item ingest of a page that the project and its file both have', () => {
  it('takes the change of the file alone', async () => {
    const { edits, words, line } = await compiled();
    edits('Two.', 'Deux.');
    const { exit, stderr } = await ran(...line);
    expect(stderr).not.toContain('differs');
    expect(exit).toBe(EXIT.done);
    expect(await words()).toEqual(['One.', 'Deux.', 'Three.']);
  });

  it('leaves a change of the project alone, and says so', async () => {
    const { page, words, line } = await compiled();
    page('One.', 'Deux.', 'Three.');
    const { exit, stderr } = await ran(...line);
    expect(stderr).toContain('intro.md: the project has changes since this file last came in');
    expect(exit).toBe(EXIT.done);
    expect(await words()).toEqual(['One.', 'Deux.', 'Three.']);
  });

  it('keeps both changes at two places, and asks nothing of them again', async () => {
    const { page, edits, words, line } = await compiled();
    page('Un.', 'Two.', 'Three.');
    edits('Three.', 'Trois.');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(await words()).toEqual(['Un.', 'Two.', 'Trois.']);
    page('Un.', 'Two.', 'Drei.');
    edits('One.', 'Eins.');
    const { exit, stderr } = await ran(...line);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('The project has: "Un.". The file has: "Eins.".');
    expect(await words()).toEqual(['Un.', 'Two.', 'Drei.']);
  });

  it('changes nothing where both changed the same text and nobody answers, and names the page', async () => {
    const { page, edits, words, line, file, scriv, docs } = await compiled();
    page('One.', 'Ours.', 'Three.');
    edits('Two.', 'Theirs.');
    edits('Three.', 'Trois.');
    const { exit, stderr } = await ran(...line, '--no-input');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toMatch(
      /intro\.md: "[^"]+" \[INTRO\]: the project and the file differ, and neither has the text as it was when the file last came in or went out, so nothing says which of them changed last\. The project has: "Ours\."\. The file has: "Theirs\."\. So the project keeps its text there\./,
    );
    expect(await words()).toEqual(['One.', 'Ours.', 'Trois.']);
    expect(fs.readFileSync(file, 'utf8')).toContain('Theirs.');
    const again = await ran(...line, '--no-input');
    expect(idIn(again.stderr)).toBe(idIn(stderr));
    const missed = await ran('project', 'compile', scriv, '-o', docs);
    expect(missed.stderr).toContain('intro.md');
    expect(fs.readFileSync(file, 'utf8')).toContain('Theirs.');
  });

  it.each([
    ['project', '1', ['One.', 'Ours.', 'Three.']],
    ['file', '2', ['One.', 'Theirs.', 'Three.']],
    ['both', '3', ['One.', 'Ours.', 'Theirs.', 'Three.']],
  ])(
    'takes the side %s from a person at the terminal, or from --side',
    async (side, nth, gives) => {
      const asked = await compiled();
      asked.page('One.', 'Ours.', 'Three.');
      asked.edits('Two.', 'Theirs.');
      const { stderr, exit } = await answered(nth, ...asked.line);
      expect(stderr).toContain('Which text does the page take?');
      expect(exit).toBe(EXIT.done);
      expect(await asked.words()).toEqual(gives);
      const next = await ran(...asked.line, '--no-input');
      expect(next.exit).toBe(EXIT.done);
      expect(await asked.words()).toEqual(gives);

      const given = await compiled();
      given.page('One.', 'Ours.', 'Three.');
      given.edits('Two.', 'Theirs.');
      const dry = await ran(...given.line, '--dry-run');
      expect(await given.words()).toEqual(['One.', 'Ours.', 'Three.']);
      const told = await ran(...given.line, '--side', `${idIn(dry.stderr)}=${side}`);
      expect(told.exit).toBe(EXIT.done);
      expect(await given.words()).toEqual(gives);
    },
  );

  it('says that it can not tell with a record from before, and names each page that it would change', async () => {
    const { edits, words, line, record } = await compiled();
    const { texts: _, ...before } = JSON.parse(fs.readFileSync(record, 'utf8'));
    fs.writeFileSync(record, JSON.stringify(before));
    edits('Two.', 'Deux.');
    const { exit, stderr } = await ran(...line);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toMatch(/intro\.md: "[^"]+" \[INTRO\]: .*nothing says which of them changed/);
    expect(await words()).toEqual(PAGE);
    expect((await ran(...line, '--side', 'all=file')).exit).toBe(EXIT.done);
    expect(await words()).toEqual(['One.', 'Deux.', 'Three.']);
    edits('One.', 'Un.');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(await words()).toEqual(['Un.', 'Deux.', 'Three.']);
  });

  it('keeps a text that the project put back after an ingest that left a place open', async () => {
    const { page, edits, words, line } = await compiled();
    page('One.', 'Ours.', 'Three.');
    edits('Two.', 'Theirs.');
    edits('Three.', 'Trois.');
    expect((await ran(...line, '--no-input')).exit).toBe(EXIT.failed);
    page('One.', 'Ours.', 'Three.');
    expect((await ran(...line, '--no-input')).exit).toBe(EXIT.failed);
    expect(await words()).toEqual(['One.', 'Ours.', 'Three.']);
  });

  it.each([
    ['a sync folder brought both', (made: Made) => Promise.resolve(made.page(...PULLED))],
    ['the ingest saved with no record', (made: Made) => ran(...made.line)],
  ])('asks where %s, and the project then has the text of the record again', async (_, brings) => {
    const made = await compiled();
    const { page, edits, words, line, record } = made;
    const old = fs.readFileSync(record);
    edits('Two.', 'Deux.');
    await brings(made);
    expect(await words()).toEqual(PULLED);
    fs.writeFileSync(record, old);
    page(...PAGE);
    const { exit, stderr } = await ran(...line, '--no-input');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('Something wrote the item since then too');
    expect(await words()).toEqual(PAGE);
  });

  it('names an item that takes a change of the file and that something wrote since', async () => {
    const { page, edits, words, line, scriv } = await compiled();
    // A sync folder brought both, then the project put one text back and changed another one.
    edits('Two.', 'Deux.');
    page('One.', 'Deux.', 'Three.');
    page('One.', 'Two.', 'Drei.');
    const { exit, stderr } = await ran(...line);
    expect(exit).toBe(EXIT.done);
    expect(await words()).toEqual(['One.', 'Deux.', 'Drei.']);
    expect(stderr).toMatch(
      /intro\.md: "[^"]+" \[INTRO\] takes a change of the file, and something/,
    );
    expect(fs.readdirSync(path.join(scriv, 'Snapshots'))).toContain('INTRO.snapshots');
  });

  it('sees an edit from a no-break space to a space', async () => {
    const { page, words, line, scriv, docs } = await compiled();
    page('One.', 'Two\\~words.', 'Three.');
    expect((await ran('project', 'compile', scriv, '-o', docs)).exit).toBe(EXIT.done);
    page('One.', 'Two words.', 'Three.');
    expect((await ran(...line, '--no-input')).exit).toBe(EXIT.done);
    expect(await words()).toEqual(['One.', 'Two words.', 'Three.']);
  });

  it('asks of a paragraph that the project took out and the file moved', async () => {
    const { page, edits, words, line } = await compiled();
    page('Two.', 'Three.');
    edits('One.\n', '');
    edits('Three.\n', 'Three.\nOne.\n');
    expect((await ran(...line, '--no-input')).exit).toBe(EXIT.failed);
    expect(await words()).toEqual(['Two.', 'Three.']);
  });

  it('keeps no text in the record', async () => {
    const { record } = await compiled();
    const { texts } = JSON.parse(fs.readFileSync(record, 'utf8'));
    expect(texts['Book.scriv']['../docs']['intro.md'].text).toMatch(/^[-0-9a-f:, ~]+$/);
  });

  it('refuses a side that fits no place', async () => {
    const { page, edits, line } = await compiled();
    page('One.', 'Ours.', 'Three.');
    edits('Two.', 'Theirs.');
    const { stderr } = await ran(...line, '--dry-run');
    const id = idIn(stderr);
    expect(await wrong([...line, '--side', 'x=file'])).toContain('has the ID x');
    expect(await wrong([...line, '--side', 'x=mine'])).toContain('"x=mine" names no side');
    expect(await wrong([...line, '--side', `${id}=file,${id}=both`])).toContain(
      `gives the place ${id} two sides, file and both`,
    );
  });
});

describe('project uncompile of a page that a compile wrote since the last commit', () => {
  it('leaves a text that the project put back, where the file never changed', async () => {
    const { page, compile, words, uncompiles } = await compiled({ isInGit: true });
    page('One.', 'Compiled.', 'Three.');
    await compile();
    page(...PAGE);
    const { exit, stdout } = await ran(...uncompiles);
    expect(exit).toBe(EXIT.done);
    expect(stdout).not.toContain('Compiled.');
    expect(await words()).toEqual(PAGE);
  });

  it('takes a change of the file beside it, and asks nothing of it again', async () => {
    const { page, compile, edits, words, uncompiles, line } = await compiled({ isInGit: true });
    page('One.', 'Compiled.', 'Three.');
    await compile();
    page('Un.', 'Two.', 'Three.');
    edits('Three.', 'Trois.');
    expect((await ran(...uncompiles)).exit).toBe(EXIT.done);
    expect(await words()).toEqual(['Un.', 'Two.', 'Trois.']);
    expect((await ran(...line, '--no-input')).exit).toBe(EXIT.done);
    expect(await words()).toEqual(['Un.', 'Two.', 'Trois.']);
  });

  it.each([
    ['project', ['One.', 'Two.', 'Three.']],
    ['file', ['One.', 'Theirs.', 'Three.']],
    ['both', ['One.', 'Two.', 'Theirs.', 'Three.']],
  ])(
    'asks where both changed the text of the compile, and takes the side %s',
    async (side, gives) => {
      const { page, compile, edits, words, uncompiles } = await compiled({ isInGit: true });
      page('One.', 'Compiled.', 'Three.');
      await compile();
      page(...PAGE);
      edits('Compiled.', 'Theirs.');
      const open = await ran(...uncompiles);
      expect(open.exit).toBe(EXIT.failed);
      expect(open.stderr).toContain('The project has: "Two.". The file has: "Theirs.".');
      expect(await words()).toEqual(PAGE);
      const dry = await ran(...uncompiles, '--dry-run', '--json');
      expect(dry.exit).toBe(EXIT.failed);
      const { sides } = JSON.parse(dry.stdout);
      expect(sides).toMatchObject([{ cause: 'both', project: 'Two.', inFile: 'Theirs.' }]);
      const { exit } = await ran(...uncompiles, '--side', `${sides[0].id}=${side}`);
      expect(exit).toBe(EXIT.done);
      expect(await words()).toEqual(gives);
    },
  );

  it('asks where something wrote the item since, and names it where the item has another change', async () => {
    const { page, compile, edits, words, uncompiles } = await compiled({ isInGit: true });
    await compile();
    page(...PAGE);
    edits('Two.', 'Deux.');
    const open = await ran(...uncompiles);
    expect(open.exit).toBe(EXIT.failed);
    expect(open.stderr).toContain('Something wrote the item since then too');
    page('Un.', 'Two.', 'Three.');
    const { exit, stderr } = await ran(...uncompiles);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toMatch(/\[INTRO\] takes a change of the file, and something wrote/);
    expect(await words()).toEqual(['Un.', 'Deux.', 'Three.']);
  });
});

it('keeps no record of an uncompile of a .scriv alone, which stops outside a repository', async () => {
  const top = outsideRepo();
  const scriv = writeProject(path.join(top, 'Book.scriv'));
  const docs = path.join(top, 'docs');
  expect((await ran('project', 'compile', scriv, '-o', docs)).exit).toBe(EXIT.done);
  const { exit, stderr } = await ran('project', 'uncompile', scriv, '-o', docs);
  expect(exit).not.toBe(EXIT.done);
  expect(stderr).toContain('git repository');
  expect(fs.readdirSync(top)).not.toContain(WRITTEN_FILES);
});

describe('a record that nothing can write', () => {
  it.each(['ingest', 'uncompile'] as const)('stops the %s before it saves', async (way) => {
    const { edits, words, line, uncompiles } = await compiled({ isInGit: true });
    edits('Two.', 'Deux.');
    const rename = disk.rename.bind(disk);
    const refuse = vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      if (to.endsWith(WRITTEN_FILES)) {
        throw new Error('The disk is full');
      }
      await rename(from, to);
    });
    const { exit, stderr } = await ran(...(way === 'ingest' ? line : uncompiles));
    refuse.mockRestore();
    expect(exit).not.toBe(EXIT.done);
    expect(stderr).toContain('The disk is full');
    expect(await words()).toEqual(PAGE);
  });
});

/** A page that came in by its name, with its file, whose name has the ID of its item. */
async function named(...more: string[]) {
  const { scriv, line: ingest } = await compiled({ hasRules: false });
  const folder = path.join(path.dirname(path.dirname(scriv)), 'in');
  writeFiles([[path.join(folder, 'part/new.md'), 'Alpha.\n\nBeta.\n']]);
  const line = [...ingest.slice(0, -1), folder, ...more];
  expect((await ran(...line)).exit).toBe(EXIT.done);
  const file = fs
    .readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .find((each) => each.endsWith('.md'))!;
  const id = /\[([^\]]+)\]\.md$/.exec(file)![1]!;
  const text = path.join(scriv, 'Files/Data', id, 'content.rtf');
  const write = (...paragraphs: string[]) => writeFiles([[text, rtf(paragraphs)]]);
  const edit = (words: string) => writeFiles([[path.join(folder, file), words]]);
  const words = () => fs.readFileSync(text, 'utf8');
  return { line, write, edit, words, id, scriv };
}

describe('item ingest with no settings of the Ingest stage', () => {
  it('takes the text of a file that alone changed, names the item and keeps a snapshot', async () => {
    const { line, edit, words, id, scriv } = await named();
    edit('Alpha.\n\nBeta theirs.\n');
    const { exit, stderr } = await ran(...line);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(`[${id}] takes the text of the file in the place of its own`);
    expect(words()).toContain('Beta theirs.');
    expect(fs.readdirSync(path.join(scriv, 'Snapshots'))).toContain(`${id}.snapshots`);
  });

  it('leaves an edit of the project alone where the file never changed', async () => {
    const { line, write, words } = await named();
    write('Alpha mine.', 'Beta.');
    const { exit, stderr } = await ran(...line);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain('the project has changes since this file last came in');
    expect(words()).toContain('Alpha mine.');
  });

  it('asks where both changed, and takes the side that a person gives', async () => {
    const { line, write, edit, words } = await named();
    write('Alpha mine.', 'Beta.');
    edit('Alpha.\n\nBeta theirs.\n');
    const open = await ran(...line, '--no-input');
    expect(open.exit).toBe(EXIT.failed);
    expect(open.stderr).toContain('The project has: "Alpha mine.\\nBeta.".');
    expect(words()).toContain('Alpha mine.');
    expect(await wrong([...line, '--side', 'nonsense'])).toContain('names no side of a place');
    expect(await wrong([...line, '--side', 'x=file'])).toContain('has the ID x');
    const { exit } = await ran(...line, '--side', `${idIn(open.stderr)}=file`);
    expect(exit).toBe(EXIT.done);
    expect(words()).toContain('Beta theirs.');
  });
});
