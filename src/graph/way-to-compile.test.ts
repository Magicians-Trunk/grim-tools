/** No removal and no move of a step stops the compile where every tool works. */
import { describe, expect, it } from 'vite-plus/test';
import { postPath } from '../compile/post-process.ts';
import { prePath } from '../compile/pre-process.ts';
import {
  chain,
  levelOf,
  pre,
  toolSettings,
  wiresOf,
  withPosts,
  withPres,
} from '../../test/graphs.ts';
import { checkGraph } from './check-graph.ts';
import type { CompileGraph, Level, Wire } from './compile-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from './levels.ts';
import { drawMove, movedNode, moveNode } from './move-node.ts';
import { removeNode } from './remove-node.ts';

type Codes = Record<string, number>;
/** The steps of a stage that run, and whether its path ends short of the stage's end. */
function runOf(graph: CompileGraph, path: typeof prePath | typeof postPath, codes: Codes = {}) {
  const runs = new Map<string, { exitCode: number }>();
  for (;;) {
    const { next, stopped } = path(graph, runs);
    if (next === undefined) {
      return { ran: [...runs.keys()], stops: stopped.length > 0 };
    }
    runs.set(next.id, { exitCode: codes[next.id] ?? 0 });
  }
}
const compiles = (graph: CompileGraph, codes?: Codes) => !runOf(graph, prePath, codes).stops;

const wire = (from: string, to: string, on?: Wire['on']) => ({
  [`${from}->${to}`]: { from, to, ...(on === undefined ? {} : { on }) },
});
const pres = (ids: string[], ...wires: Record<string, Wire>[]) =>
  withPres(
    Object.fromEntries(ids.map((id) => [id, pre(`/bin/${id}`)])),
    Object.assign({}, ...wires),
  );
const before = (graph: CompileGraph) => wiresOf(graph, BEFORE_COMPILE);

describe('the way to the compile', () => {
  /** A step on each way from a, and both lead on to the compile. */
  const both = pres(
    ['a', 'b', 'c'],
    wire('a', 'b', 'success'),
    wire('b', BEFORE_COMPILE),
    wire('a', 'c', 'failure'),
    wire('c', BEFORE_COMPILE),
  );

  it('stays where the step on success goes, or moves', () => {
    const { graph, follows } = removeNode(both, 'b');
    expect(before(graph)).toEqual([
      'a -> before-compile',
      'a -> c on failure',
      'c -> before-compile',
    ]);
    expect(follows).toEqual([{ from: 'a', to: BEFORE_COMPILE }]);
    for (const place of [{ starts: AFTER_COMPILE }, { before: 'a' }] as const) {
      const moved = moveNode(both, 'b', place);
      expect(checkGraph(moved)).toEqual([]);
      expect(compiles(moved)).toBe(true);
      expect(drawMove(both, 'b', place)).toEqual(moved);
    }
  });

  it('is named where it goes with a step on a failure', () => {
    const { graph, follows } = removeNode(both, 'c');
    expect(before(graph)).toEqual(['a -> b on success', 'b -> before-compile']);
    expect(follows).toEqual([{ from: 'a', to: BEFORE_COMPILE, on: 'failure', gone: true }]);
  });

  it('is named where a move takes it, and not where the step still leads along it', () => {
    const lost = { from: 'a', to: BEFORE_COMPILE, on: 'failure', gone: true };
    for (const place of [{ starts: AFTER_COMPILE }, { before: 'a' }] as const) {
      expect(movedNode(both, 'c', place).follows).toEqual([lost]);
    }
    expect(movedNode(both, 'c', { after: 'a', on: 'failure' }).follows).toEqual([]);
    expect(movedNode(both, 'c', { after: 'b', on: 'failure' }).follows).toEqual([lost]);
  });

  it('is not named where the step still leads along it by another path', () => {
    const code = pres(
      ['a', 'b', 'c', 'd'],
      wire('a', 'b', 'failure'),
      wire('b', BEFORE_COMPILE),
      wire('a', 'c', 3),
      wire('c', 'd'),
      wire('d', BEFORE_COMPILE),
      wire('a', BEFORE_COMPILE),
    );
    for (const change of [
      removeNode,
      (graph: CompileGraph, id: string) => movedNode(graph, id, { starts: AFTER_COMPILE }),
    ]) {
      // Exit code 3 is a failure too, so it still leads along b. Any other failure led only along b.
      expect(change(code, 'c').follows.filter(({ gone }) => gone)).toEqual([]);
      expect(change(code, 'b').follows).toEqual([
        { from: 'a', to: BEFORE_COMPILE, on: 'failure', gone: true },
      ]);
    }
    // A step that goes on after its own failure leads along the wire with no branch.
    const goesOn = pres(['a', 'c'], wire('a', 'c', 'failure'), wire('c', BEFORE_COMPILE));
    Object.assign(levelOf(goesOn, BEFORE_COMPILE).wires, wire('a', BEFORE_COMPILE));
    const lost = [{ from: 'a', to: BEFORE_COMPILE, on: 'failure', gone: true }];
    expect(removeNode(goesOn, 'c').follows).toEqual(lost);
    levelOf(goesOn, BEFORE_COMPILE).nodes['a'] = pre('/bin/a', { stopOnFailure: false });
    expect(removeNode(goesOn, 'c').follows).toEqual([]);
    // The moved step can lead there itself, by the steps that it now goes before.
    expect(movedNode(code, 'c', { after: 'b' }).follows.filter(({ gone }) => gone)).toEqual([]);
  });

  it('is named where a move has the compile follow another step', () => {
    expect(movedNode(both, 'b', { starts: AFTER_COMPILE }).follows).toEqual([]);
    const apart = pres(['a', 'b'], wire('a', BEFORE_COMPILE), wire('a', 'b'));
    expect(movedNode(apart, 'a', { starts: AFTER_COMPILE }).follows).toEqual([
      { from: 'b', to: BEFORE_COMPILE },
    ]);
  });

  it('goes on from the last step that works, where the step that led to the compile goes', () => {
    const apart = pres(
      ['a', 'b', 'c', 'd'],
      wire('a', BEFORE_COMPILE),
      wire('a', 'b'),
      wire('c', 'd', 'failure'),
      wire('d', BEFORE_COMPILE),
    );
    const { graph, follows } = removeNode(apart, 'a');
    expect(before(graph)).toEqual([
      'b -> before-compile',
      'c -> before-compile',
      'c -> d on failure',
      'd -> before-compile',
    ]);
    expect(follows).toEqual([
      { to: 'b' },
      { from: 'b', to: BEFORE_COMPILE },
      { from: 'c', to: BEFORE_COMPILE },
    ]);
    expect(compiles(moveNode(apart, 'a', { starts: AFTER_COMPILE }))).toBe(true);
  });

  it('is named where it left a group, and stops a removal that would lose it, with a way out', () => {
    const chained = pres(
      ['a', 'b'],
      wire('a', 'b', 'failure'),
      wire('a', BEFORE_COMPILE),
      wire('b', BEFORE_COMPILE),
    );
    const level = levelOf(chained, BEFORE_COMPILE);
    const grouped = (wires: Record<string, Wire>, ...ids: string[]): CompileGraph => {
      const nodes = Object.fromEntries(ids.map((id) => [id, pre(`/bin/${id}`)]));
      const inner = { type: 'group', bypassed: false, settings: { name: 'Mine' }, nodes, wires };
      Object.assign(level, { nodes: { mine: inner }, wires: chain('mine', BEFORE_COMPILE) });
      return structuredClone(chained);
    };
    const recovers = grouped(wire('a', 'b', 'failure'), 'a', 'b');
    expect(removeNode(recovers, 'b').follows).toEqual([
      { from: 'a', to: BEFORE_COMPILE, on: 'failure', gone: true },
    ]);
    const splits = grouped(
      { ...wire('a', 'b', 'success'), ...wire('a', 'c', 'failure') },
      'a',
      'b',
      'c',
    );
    expect(compiles(splits)).toBe(true);
    const refusal = new GraphChangeError(
      'Nothing would lead on to the compile once "a" works. Move or remove "c" first.',
    );
    expect(() => removeNode(splits, 'b')).toThrow(refusal);
    expect(() => moveNode(splits, 'b', { starts: AFTER_COMPILE })).toThrow(refusal);
    const { graph } = removeNode(removeNode(splits, 'c').graph, 'b');
    expect(compiles(graph)).toBe(true);
  });
});

/** A step with each that comes after it, which a move takes along. */
function along({ wires }: Level, id: string) {
  const found = new Set([id]);
  for (const each of found) {
    Object.values(wires).forEach(({ from, to }) => from === each && found.add(to));
  }
  return found;
}

/** The change that a place makes, or a removal with none. None where the graph refuses it. */
function madeBy(
  graph: CompileGraph,
  id: string,
  place: Parameters<typeof moveNode>[2] | undefined,
) {
  try {
    return place === undefined ? removeNode(graph, id).graph : moveNode(graph, id, place);
  } catch (error) {
    if (error instanceof GraphChangeError) {
      return undefined;
    }
    throw error;
  }
}

/** Numbers that look random, and are the same in each run. */
function numbers(seed: number) {
  let last = seed;
  return (below: number) => {
    last = (last * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor(last / 256) % below;
  };
}
/** Each seed gives graphs of its own, in a test of its own, so that no test is long. */
const SEEDS = [1, 2, 3, 4, 5];
const GRAPHS = 300;
const WAYS = [undefined, undefined, 'success', 'failure', 3] as const;

describe.each(SEEDS)('a random graph of seed %i', (seed) => {
  const pick = numbers(seed);
  /** Steps that mostly follow one step before them, on any way. */
  function wiresAmong(ids: string[], end?: string) {
    const wires: Record<string, Wire> = {};
    for (const [at, to] of ids.entries()) {
      if (at > 0 && pick(6) > 0) {
        Object.assign(wires, wire(ids[pick(at)]!, to, WAYS[pick(WAYS.length)]));
      }
    }
    for (const id of end === undefined ? [] : ids) {
      if (pick(5) === 0 || !Object.values(wires).some(({ from }) => from === id)) {
        Object.assign(wires, wire(id, end!));
      }
    }
    return wires;
  }
  function graphOf(): CompileGraph {
    const first = ['p1', 'p2', 'p3', 'p4'].slice(0, pick(5));
    const last = ['q1', 'q2', 'q3', 'q4'].slice(0, pick(5));
    const settings = () => toolSettings('/bin/x', { stopOnFailure: pick(3) > 0 });
    const step = <Type extends 'pre' | 'post'>(type: Type) => ({
      type,
      bypassed: false,
      settings: settings(),
    });
    const posts = withPosts(
      Object.fromEntries(last.map((id) => [id, step('post')])),
      wiresAmong(last),
    );
    return withPres(
      Object.fromEntries(first.map((id) => [id, step('pre')])),
      wiresAmong(first, BEFORE_COMPILE),
      posts,
    );
  }
  it('still compiles after a change where every tool works, and runs no step that did not run', () => {
    const wrong: object[] = [];
    let changed = 0;
    for (let at = 0; at < GRAPHS; at += 1) {
      const graph = graphOf();
      const [first, last] = [levelOf(graph, BEFORE_COMPILE), levelOf(graph, AFTER_COMPILE)];
      const ids = [...Object.keys(first.nodes), ...Object.keys(last.nodes)];
      if (ids.length < 2 || checkGraph(graph).length > 0) {
        continue;
      }
      const id = ids[pick(ids.length)]!;
      const next = [BEFORE_COMPILE, AFTER_COMPILE, ...ids][pick(ids.length + 2)]!;
      const place = [
        { after: next },
        { before: next },
        { after: next, on: 'failure' as const },
        { after: next, on: 'success' as const },
        { starts: AFTER_COMPILE } as const,
      ][pick(8)];
      const made = madeBy(graph, id, place);
      if (made === undefined) {
        continue;
      }
      changed += 1;
      const codes = Object.fromEntries(ids.map((each) => [each, [0, 0, 1, 3][pick(4)]!]));
      // The step itself, and those that keep their way after it (A1), can run in a new case.
      const own = along(id in first.nodes ? first : last, id);
      const added = [prePath, postPath].flatMap((path) => {
        const ran = new Set(runOf(graph, path, codes).ran);
        return runOf(made, path, codes).ran.filter((each) => !ran.has(each) && !own.has(each));
      });
      if (checkGraph(made).length > 0 || compiles(made) < compiles(graph) || added.length > 0) {
        wrong.push({ id, place, wires: [first.wires, last.wires], codes, added });
      }
    }
    expect(wrong).toEqual([]);
    expect(changed).toBeGreaterThan(GRAPHS / 4);
  });
});
