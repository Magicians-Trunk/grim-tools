import { fixtureModel, refusalOf, unreadModel } from '../../test/fixture-project.ts';
import { describe, expect, it } from 'vite-plus/test';
import { flatten, isFailedRead, setCustomField, TARGET_FILE_FIELD } from 'scriv-tools';
import {
  describeInputProblem,
  knownWrites,
  nodesToTakeFrom,
  postInputFaults,
} from './check-post-inputs.ts';
import {
  levelOf,
  makeProject,
  post as postFor,
  pre as preFor,
  withPosts,
  withPres,
} from '../../test/graphs.ts';
import { collapseNodes } from './collapse-graph.ts';
import type { CompileGraph } from './compile-graph.ts';
import { AFTER_COMPILE } from './levels.ts';
import type { NodeSettings } from './stage-catalog.ts';

/** A post node's settings. */
type PostSettings = NodeSettings<'post'>;

/** A post node with these inputs, whose tool writes an output artifact unless told otherwise. */
const post = (
  inputs: PostSettings['inputs'] = [],
  output: PostSettings['output'] = { artifact: 'step.json' },
) => postFor(undefined, { inputs, output });

describe('the nodes that a node can take files from', () => {
  it('are those that run before it and make an output artifact, whatever it takes now', () => {
    const silent = postFor();
    const graph = withPosts({ a: post(), silent, b: post([{ files: ['x.md'] }]), c: post() });
    expect(nodesToTakeFrom(graph, 'b')).toEqual(['write', 'a']);
    expect(nodesToTakeFrom(graph, 'c')).toEqual(['write', 'a', 'b']);
  });

  it('are pre-process nodes alone for a pre-process node', () => {
    const first = preFor(undefined, { output: { files: ['x.md'] } });
    const graph = withPres({ first, second: preFor() });
    expect(nodesToTakeFrom(graph, 'first')).toEqual([]);
    expect(nodesToTakeFrom(graph, 'second')).toEqual(['first']);
  });

  it('are the same where another node takes files that it cannot', () => {
    const graph = withPosts({ a: post([{ node: 'gone' }]), b: post() });
    expect(nodesToTakeFrom(graph, 'b')).toEqual(['write', 'a']);
  });

  it('are none for a node that takes no files', () => {
    expect(nodesToTakeFrom(withPosts({ a: post() }), 'write')).toEqual([]);
  });
});

describe("the checks of a post node's inputs", () => {
  it('find nothing in a chain of scripts with no inputs, or in one where each takes from the one before', () => {
    expect(postInputFaults(withPosts({ a: post(), b: post(), c: post() }))).toEqual([]);
    const graph = withPosts({
      processing: post([{ node: 'write' }]),
      post: post([{ node: 'processing' }, { files: ['extra.md'] }, { script: '/bin/list.sh' }]),
    });
    expect(postInputFaults(graph)).toEqual([]);
  });

  it('find an input that runs later, that is no node, or that is no Write or post node', () => {
    const inputs = [{ node: 'b' }, { node: 'gone' }, { node: 'project' }];
    const graph = withPosts({ a: post(inputs), b: post() });
    expect(postInputFaults(graph)).toEqual([
      { kind: 'input-not-earlier', node: 'a', type: 'post', input: 'b' },
      { kind: 'input-not-earlier', node: 'a', type: 'post', input: 'gone' },
      { kind: 'input-not-earlier', node: 'a', type: 'post', input: 'project' },
    ]);
  });

  it('find an input on a branch beside the node, which runs on another path', () => {
    const graph = withPosts(
      { lint: post(), fix: post(), report: post([{ node: 'fix' }]) },
      {
        w1: { from: 'lint', to: 'fix', on: 'failure' },
        w2: { from: 'lint', to: 'report', on: 'success' },
      },
    );
    expect(postInputFaults(graph)).toEqual([
      { kind: 'input-not-earlier', node: 'report', type: 'post', input: 'fix' },
    ]);
  });

  it('find an input from a post node that makes no output artifact', () => {
    const lint = postFor();
    const graph = withPosts({ lint, docs: post([{ node: 'lint' }]) });
    expect(postInputFaults(graph)).toEqual([
      { kind: 'input-makes-nothing', node: 'docs', type: 'post', input: 'lint' },
    ]);
  });

  it('take the post nodes inside a group before the node, and those before the group', () => {
    const steps = withPosts({
      api: post(),
      inner: post([{ node: 'api' }]),
      later: post([{ node: 'inner' }, { node: 'site' }]),
      site: post([{ node: 'inner' }, { node: 'api' }]),
    });
    const { graph } = collapseNodes(steps, ['inner', 'later'], 'Steps');
    expect(Object.keys(levelOf(graph, AFTER_COMPILE).nodes)).toEqual(['api', 'site', 'group']);
    expect(postInputFaults(graph)).toEqual([
      { kind: 'input-not-earlier', node: 'later', type: 'post', input: 'site' },
    ]);
  });
});

describe("the checks of a pattern on a node's output", () => {
  it.each([
    [`**/${'*a'.repeat(12)}x`, 'takes too many steps to match'],
    ['('.repeat(20_000), 'is longer than 4096 characters'],
  ])('find one that can never be matched', (pattern, why) => {
    const graph = withPosts({ site: post([{ node: 'write', pattern }]) });
    const [fault, ...more] = postInputFaults(graph, ['a'.repeat(60)]);
    expect(more).toEqual([]);
    expect(fault).toMatchObject({ kind: 'pattern-too-slow', node: 'site', input: 'write' });
    const said = describeInputProblem(fault!);
    expect(said).toContain('The post node "site" takes the files of "write"');
    expect(said).toContain(why);
  });

  it("find a pattern that matches none of Write's files, when they are known", () => {
    const graph = withPosts({ site: post([{ node: 'write', pattern: 'api/*.md' }]) });
    expect(postInputFaults(graph)).toEqual([]);
    expect(postInputFaults(graph, ['docs/install.md', 'README.md'])).toEqual([
      {
        kind: 'pattern-matches-nothing',
        node: 'site',
        type: 'post',
        input: 'write',
        pattern: 'api/*.md',
      },
    ]);
    expect(postInputFaults(graph, ['api/index.md'])).toEqual([]);
  });

  it('find one that matches none of the plain paths a post node sets by hand', () => {
    const graph = withPosts({
      pdf: post([], { files: ['book.pdf', 'book.epub'] }),
      pages: post([], { files: ['<$outputname>.html'] }),
      site: post([], { files: ['site/*.html'] }),
      mail: post([
        { node: 'pdf', pattern: '*.pdf' },
        { node: 'pdf', pattern: '*.html' },
        { node: 'pages', pattern: '*.pdf' },
        { node: 'site', pattern: '*.pdf' },
      ]),
    });
    expect(postInputFaults(graph)).toEqual([
      {
        kind: 'pattern-matches-nothing',
        node: 'mail',
        type: 'post',
        input: 'pdf',
        pattern: '*.html',
      },
    ]);
  });
});

/** The file of the text of the fixture's item with no title. */
const UNTITLED = 'Files/Data/UNTITLED/content.rtf';

/** The fixture with these TargetFile values, by the items' IDs, over documents it has not read. */
async function writing(files: Record<string, string>) {
  const unread = await unreadModel();
  for (const item of flatten(unread.model.project.binder)) {
    setCustomField(unread.model.project, item, TARGET_FILE_FIELD, files[item.id] ?? '');
  }
  return unread;
}

describe('what Write makes for a project', () => {
  it('is not known for a project with no TargetFile field', async () => {
    const model = await fixtureModel();
    model.project.customFields = [];
    expect(await knownWrites(model)).toBeUndefined();
  });

  it("is each item's file, by the value of its TargetFile field", async () => {
    const { model } = await writing({ PART: 'README.md', INTRO: 'guide', UNTITLED: '' });
    expect(await knownWrites(model)).toEqual(['README.md', 'guide/intro.md']);
  });

  it('reads the text of an item with no title in a folder alone', async () => {
    const { model, asked } = await writing({ PART: 'a.md', INTRO: 'docs', UNTITLED: 'docs' });
    expect(await knownWrites(model)).toEqual(['a.md', 'docs/intro.md', 'docs/first-line.md']);
    expect(asked).toEqual([UNTITLED, 'Files/Data/UNTITLED/content.styles']);
  });

  it('stops on a read that fails, and calls no file untitled', async () => {
    const { model, locked } = await writing({ UNTITLED: 'docs' });
    locked.add(UNTITLED);
    const failed: unknown = await knownWrites(model).catch((error: unknown) => error);
    expect(isFailedRead(failed)).toBe(true);
    expect(String(failed)).toContain(refusalOf(UNTITLED));
  });
});

/** A pre-process node with these inputs, whose tool writes an output artifact unless told otherwise. */
const pre = (
  inputs: PostSettings['inputs'] = [],
  output: PostSettings['output'] = { artifact: 'step.json' },
) => preFor(undefined, { inputs, output });

/** These pre-process nodes, each wired after the one before it, and one post node, `last`. */
const preChain = (pres: Record<string, ReturnType<typeof pre>>, last = post()): CompileGraph =>
  withPres(pres, undefined, withPosts({ last }));

describe("the checks of a pre-process node's inputs", () => {
  it('find nothing where each takes from a pre-process node before it', () => {
    const graph = preChain({
      fetch: pre([{ files: ['notes.md'] }]),
      fill: pre([{ node: 'fetch', pattern: '*.md' }], { files: ['notes.md'] }),
      tidy: pre([{ node: 'fill', pattern: '*.md' }]),
    });
    expect(postInputFaults(graph)).toEqual([]);
  });

  it('find an input from Write, a post node, or a pre-process node after it', () => {
    const graph = preChain({
      fetch: pre([{ node: 'write' }, { node: 'last' }, { node: 'fill' }]),
      fill: pre(),
    });
    expect(postInputFaults(graph)).toEqual([
      { kind: 'input-not-earlier', node: 'fetch', type: 'pre', input: 'write' },
      { kind: 'input-not-earlier', node: 'fetch', type: 'pre', input: 'last' },
      { kind: 'input-not-earlier', node: 'fetch', type: 'pre', input: 'fill' },
    ]);
  });

  it('find an input from one that makes no artifact, and a pattern that matches none of its files', () => {
    const fetch = preFor();
    const graph = preChain({
      fetch,
      fill: pre([{ files: ['a.md'] }], { files: ['a.md'] }),
      tidy: pre([{ node: 'fetch' }, { node: 'fill', pattern: '*.txt' }]),
    });
    expect(postInputFaults(graph)).toEqual([
      { kind: 'input-makes-nothing', node: 'tidy', type: 'pre', input: 'fetch' },
      {
        kind: 'pattern-matches-nothing',
        node: 'tidy',
        type: 'pre',
        input: 'fill',
        pattern: '*.txt',
      },
    ]);
  });

  it("keep a post node from taking a pre-process node's output", () => {
    const graph = preChain({ fetch: pre() }, post([{ node: 'fetch' }]));
    expect(postInputFaults(graph)).toEqual([
      { kind: 'input-not-earlier', node: 'last', type: 'post', input: 'fetch' },
    ]);
  });
});

describe("the checks of a Make Project node's inputs", () => {
  it('find nothing where it takes from Write or a post node, and a post node takes from it', () => {
    const graph = withPosts({
      tidy: post(),
      make: makeProject({ inputs: [{ node: 'write' }, { node: 'tidy' }] }),
      zip: post([{ node: 'make', pattern: '*.md' }]),
    });
    expect(postInputFaults(graph, ['a.txt'])).toEqual([]);
  });

  it('find an input from another Make Project node, and a pattern that matches none of the files', () => {
    const graph = withPosts({
      first: makeProject(),
      second: makeProject({ inputs: [{ node: 'first' }, { node: 'write', pattern: '*.md' }] }),
    });
    expect(postInputFaults(graph, ['a.txt'])).toEqual([
      { kind: 'input-not-earlier', node: 'second', type: 'make-project', input: 'first' },
      {
        kind: 'pattern-matches-nothing',
        node: 'second',
        type: 'make-project',
        input: 'write',
        pattern: '*.md',
      },
    ]);
  });
});

describe("a fault in a post node's inputs, as a sentence", () => {
  it('says what is wrong', () => {
    expect(
      describeInputProblem({ kind: 'input-not-earlier', node: 'a', type: 'post', input: 'b' }),
    ).toBe(
      'The post node "a" takes the output of "b", which is no Write, post node or Make Project node that runs before it.',
    );
    expect(
      describeInputProblem({ kind: 'input-makes-nothing', node: 'a', type: 'post', input: 'b' }),
    ).toBe('The post node "a" takes the output of "b", which makes no output artifact.');
    const pattern = {
      kind: 'pattern-matches-nothing',
      node: 'a',
      type: 'post',
      input: 'b',
      pattern: 'x',
    } as const;
    expect(describeInputProblem(pattern)).toBe(
      'The post node "a" takes the files of "b" that match "x", which matches none of the files it makes.',
    );
  });

  it('names a pre-process node, and the nodes it can take from', () => {
    expect(
      describeInputProblem({ kind: 'input-not-earlier', node: 'a', type: 'pre', input: 'b' }),
    ).toBe(
      'The pre-process node "a" takes the output of "b", which is no pre-process node that runs before it.',
    );
  });
});
