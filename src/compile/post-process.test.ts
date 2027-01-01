import * as path from 'node:path';
import {
  fixtureGraph,
  levelOf,
  makeProject,
  post,
  pre,
  toolSettings,
  withPosts as graphWithPosts,
} from '../../test/graphs.ts';
import { describe, expect, it } from 'vite-plus/test';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import { addPostNode } from '../graph/add-nodes.ts';
import { branchWire, bypassNode } from '../graph/change-graph.ts';
import { checkGraph } from '../graph/check-graph.ts';
import type { Branch, CompileGraph } from '../graph/compile-graph.ts';
import { stepOutput } from 'scriv-tools';
import type { Runs } from './chain-path.ts';
import { AFTER_COMPILE } from '../graph/levels.ts';
import { postPath } from './post-process.ts';

/** The path of a tool of this name. */
const toolOf = (name: string) => path.join(path.sep, 'usr', 'local', 'bin', name);

/** Scrivener's graph with post nodes prettier, then lint, in After Compile. */
const withPosts = (stopOnFailure = true): CompileGraph =>
  graphWithPosts({
    prettier: post(toolOf('prettier'), { stopOnFailure }),
    lint: post(toolOf('lint')),
  });

/** The post nodes, with report on a branch from prettier for how its tool ends. */
function withReport(on: Branch): CompileGraph {
  const graph = addPostNode(withPosts(), toolSettings(toolOf('report')), {
    after: 'prettier',
    on,
  }).graph;
  expect(checkGraph(graph)).toEqual([]);
  return graph;
}

/** The runs of the nodes whose tools ended with the exit code given for each. */
const ended = (codes: Record<string, number>): Runs =>
  new Map(
    Object.entries(codes).map(([id, exitCode]) => [
      id,
      { exitCode, artifact: stepOutput({ written: [] }) },
    ]),
  );

/** The runs of these nodes, each of whose tools succeeded. */
const ran = (...ids: string[]) =>
  ended(Object.fromEntries(ids.map((id) => [id, SUCCESS_EXIT_CODE])));

/** An exit code of a tool that fails. */
const FAILED = 1;

/** An exit code that a tool ends with when it is busy. */
const BUSY = 75;

/** The ID of the next node that the path gives, if any. */
const nextOf = (graph: CompileGraph, runs: Runs) => postPath(graph, runs).next?.id;

describe('the path of the post nodes', () => {
  it('is done at once for a project with no graph, or a graph with no post node', () => {
    expect(postPath(undefined, ran())).toEqual({ stopped: [] });
    expect(postPath(fixtureGraph(), ran())).toEqual({ stopped: [] });
  });

  it('gives each node in the chain that has not run, in order, then none', () => {
    const graph = withPosts();
    expect(postPath(graph, ran())).toEqual({
      next: { id: 'prettier', type: 'post', settings: toolSettings(toolOf('prettier')) },
      stopped: [],
    });
    expect(nextOf(graph, ran('prettier'))).toBe('lint');
    expect(postPath(graph, ran('prettier', 'lint'))).toEqual({ stopped: [] });
  });

  it('stops at a node whose tool failed, with no branch for the failure, and names it', () => {
    expect(postPath(withPosts(), ended({ prettier: FAILED }))).toEqual({
      stopped: ['prettier'],
    });
    const lintFailed = ended({ prettier: SUCCESS_EXIT_CODE, lint: FAILED });
    expect(postPath(withPosts(), lintFailed)).toEqual({ stopped: ['lint'] });
  });

  it('goes on after a failure when the node does not stop the chain on one', () => {
    expect(nextOf(withPosts(false), ended({ prettier: FAILED }))).toBe('lint');
  });

  it('takes no output of a step script as the run of a post node', () => {
    const artifactOnly: Runs = new Map([['prettier', stepOutput({ written: [] })]]);
    expect(nextOf(withPosts(), artifactOnly)).toBe('prettier');
  });

  it('passes through a node that is turned off', () => {
    expect(nextOf(bypassNode(withPosts(), 'prettier', true), ran())).toBe('lint');
  });

  it('passes through a pre-process node that a file of the graph puts in After Compile', () => {
    const graph = withPosts();
    levelOf(graph, AFTER_COMPILE).nodes.prettier = pre(toolOf('prettier'));
    expect(nextOf(graph, ran())).toBe('lint');
  });

  it('waits for a Make Project node, and goes on from it as from a post node', () => {
    const make = makeProject();
    const graph = graphWithPosts({ make, lint: post(toolOf('lint')) });
    expect(postPath(graph, ran())).toEqual({
      next: { id: 'make', type: 'make-project', settings: make.settings },
      stopped: [],
    });
    expect(nextOf(graph, ran('make'))).toBe('lint');
    expect(postPath(graph, ended({ make: FAILED }))).toEqual({ stopped: ['make'] });
  });

  it('starts each chain of the stage, one after another', () => {
    const graph = addPostNode(withPosts(), toolSettings(toolOf('mail'))).graph;
    expect(nextOf(graph, ran())).toBe('prettier');
    expect(nextOf(graph, ran('prettier'))).toBe('mail');
    expect(nextOf(graph, ran('prettier', 'mail'))).toBe('lint');
    expect(nextOf(graph, ended({ prettier: FAILED }))).toBe('mail');
  });
});

describe('a chain of post nodes with branches', () => {
  it('goes on after a success, and leaves out the branch for a failure', () => {
    const graph = withReport('failure');
    expect(nextOf(graph, ran('prettier'))).toBe('lint');
    expect(postPath(graph, ran('prettier', 'lint'))).toEqual({ stopped: [] });
  });

  it('goes on to the branch for a failure, and leaves out the chain', () => {
    const graph = withReport('failure');
    expect(nextOf(graph, ended({ prettier: FAILED }))).toBe('report');
    const reported = ended({ prettier: FAILED, report: SUCCESS_EXIT_CODE });
    expect(postPath(graph, reported)).toEqual({ stopped: [] });
  });

  it('goes on to the branch for a success only after a success', () => {
    const graph = withReport('success');
    expect(nextOf(graph, ran('prettier'))).toBe('lint');
    expect(postPath(graph, ran('prettier', 'lint')).next?.id).toBe('report');
    expect(postPath(graph, ended({ prettier: FAILED }))).toEqual({ stopped: ['prettier'] });
  });

  it('goes on to the branch for one exit code, and stops on any other failure', () => {
    const graph = withReport(BUSY);
    expect(nextOf(graph, ended({ prettier: BUSY }))).toBe('report');
    expect(postPath(graph, ended({ prettier: FAILED }))).toEqual({ stopped: ['prettier'] });
  });

  it('stops at the node on a branch whose own tool fails', () => {
    const failedTwice = ended({ prettier: FAILED, report: FAILED });
    expect(postPath(withReport('failure'), failedTwice)).toEqual({ stopped: ['report'] });
  });

  it('follows a branch set on a wire of the chain', () => {
    const graph = branchWire(withPosts(), 'prettier->lint', 'failure');
    expect(postPath(graph, ran('prettier'))).toEqual({ stopped: [] });
    expect(nextOf(graph, ended({ prettier: FAILED }))).toBe('lint');
  });
});
