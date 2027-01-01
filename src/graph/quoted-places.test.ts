import { describe, expect, it } from 'vite-plus/test';
import { fixtureGraph, ingestScript, post, withPosts } from '../../test/graphs.ts';
import { scriptNode } from './change-graph.ts';
import { setTool } from './change-tool.ts';
import { checkGraph, describeProblem } from './check-graph.ts';
import { BEFORE_INGEST } from './levels.ts';
import { quotedPlaceFaults } from './quoted-places.ts';

/** The faults of a post node whose arguments these are. */
const faultsOf = (args: string[], shell = true) =>
  quotedPlaceFaults(withPosts({ a: post('/bin/echo', { arguments: args, shell }) }));

/** The faults of a post node that takes these inputs. */
const faultsWith = (args: string[], inputs: { node: string }[]) =>
  quotedPlaceFaults(withPosts({ a: post('/bin/echo', { arguments: args, shell: true, inputs }) }));

describe('the check of the placeholders of a command line', () => {
  it.each([
    [['"<$inputfile>"']],
    [["'<$inputfile>'"]],
    [['"<$outputfolder>/x"', '<$inputfile>']],
    [['--title "a', '<$inputfile>"']],
    [["$'it\\'s <$inputfile>'"]],
    [['"$(cat "<$inputfile>")"']],
    [['cat <<END\n<$inputfile>\nEND']],
    [['| eval echo <$inputfile>']],
    [['; eval', '<$inputfile>']],
    [['\'a\\\' "<$projectpath>"']],
    [["'a$' '<$grimspecfolder>'"]],
    [["$'a$' '<$grimspecfolder>'"]],
    [['"a \\" <$outputname>"']],
  ])('finds the one in quotes in %j', (args) => {
    expect(faultsOf(args)).toEqual([
      { kind: 'quoted-place', node: 'a', place: expect.stringMatching(/^<\$[a-z]+>$/) },
    ]);
    expect(faultsOf(args, false)).toEqual([]);
  });

  it.each([
    [['<$inputfile> | cat >', '<$outputname>.log']],
    [["sed 's/a$/b/' <$inputfile>"]],
    [['--title "$(date)" <$inputfile>']],
    [['"$(cat <$inputfile>)" (cat <$inputfile>)']],
    [['--config=<$outputfolder>"/a b.json"']],
    [["it\\'s <$inputfile>"]],
    [['a#b <$inputfile>']],
    [['`cat <$inputfile>` "`cat <$inputfile>`"']],
    [['# it is <$inputfile>']],
    [['; eval date; cat <$inputfile>']],
    [['--eval <$inputfile> evaluate <$inputfile>']],
    [['<$outputfolder>#"a" <$inputfile>']],
    [["# it's\ncat <$inputfile>"]],
    [['cat <<< <$inputfile>']],
    [["$'it\\'s' <$inputfile>"]],
    [['"<$title>" "\\<$inputfile>"']],
  ])('takes %j', (args) => {
    expect(faultsOf(args)).toEqual([]);
  });

  it('reads the file at the end of the line where the arguments leave it out', () => {
    const write = [{ node: 'write' }];
    expect(faultsWith(['; eval echo'], write)).toHaveLength(1);
    expect(faultsWith(['<<END\nx\nEND'], write)).toHaveLength(1);
    expect(faultsWith(['; eval echo'], [])).toEqual([]);
    expect(faultsWith(['ok # note'], write)).toEqual([]);
  });

  it('passes over a node that is off', () => {
    const settings = { arguments: ['"<$inputfile>"'], shell: true };
    const graph = withPosts({ a: { ...post('/bin/echo', settings), bypassed: true } });
    expect(quotedPlaceFaults(graph)).toEqual([]);
  });

  it('names the node and the placeholder, for each kind of node that runs a tool', () => {
    const quoted = { arguments: ['"<$projectpath>"'], shell: true };
    const graph = scriptNode(fixtureGraph(), 'transformations', {
      tool: '/bin/a',
      environment: {},
      ...quoted,
    });
    graph.nodes[BEFORE_INGEST].nodes = { b: ingestScript('/bin/b', quoted) };
    const problems = checkGraph(graph);
    expect(problems.map((problem) => 'node' in problem && problem.node)).toEqual([
      'b',
      'transformations',
    ]);
    expect(describeProblem(problems[0]!)).toBe(
      'The command line of "b" has <$projectpath> in quotes, after << or after eval. There, the shell does not take it as one path, and can run a part of it. Write <$projectpath> outside them, since the command puts it in quotes by itself.',
    );
  });

  it('stops a change of a tool that leaves one', () => {
    const graph = withPosts({ a: post('/bin/echo', { arguments: ['"<$inputfile>"'] }) });
    expect(() => setTool(graph, 'a', { shell: true })).toThrow('has <$inputfile> in quotes');
    expect(() => setTool(graph, 'a', { timeLimit: 2 })).not.toThrow();
  });
});
