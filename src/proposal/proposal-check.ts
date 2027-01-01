/**
 * The check of a proposal before review. The project as the proposal would leave it compiles with
 * the project's compile settings. Its links and bookmarks go to items that it holds, and the text
 * that the proposal changes keeps each of its placeholders. The check finds only what the proposal
 * breaks, never what the project held before it. A link to an item that is not in the binder is a
 * broken link (L&L manual 10.1.2, Updating Link Text Automatically), and bookmarks are the
 * project's document references (L&L manual 10.3, Project and Document Bookmarks).
 */
import { compiledBy } from '../compile/graph-order.ts';
import { startGroup } from '../compile/start-group.ts';
import { readGrimSpecGraph } from '../graph/grimspec-graph.ts';
import { withoutPreNodes } from '../run/tool-nodes.ts';
import { compileModel, flatten, isFailedRead, placeholderText, readModel } from 'scriv-tools';
import type {
  Bookmark,
  CompileWarning,
  DocumentText,
  MarkupNode,
  ProjectEdit,
  ProjectVersion,
} from 'scriv-tools';
import { reasonOf } from '../run/tools.ts';
import { shownTitles } from './proposal-words.ts';
import type { KeptVersion, OpenProject } from './open-project.ts';
import type { CheckWords } from './words.ts';

/** Something a version of the project holds that is wrong: what it is, and what to call it. */
interface Finding {
  /** What it is, the same in each version that holds it, whatever its item's title. */
  key: string;
  /** What it is, in plain words, which name its item by title. */
  words: string;
}

/** What the check of a proposal finds. */
export interface ProposalCheck {
  /** What the proposal breaks, in plain words, each once. */
  problems: string[];
  /** Why the check compares no compile, in plain words, where it compares none. */
  notCompiled?: string;
}

/** What takes the binder's selection, which no file says: the compile group, or the contents filter. */
type BySelection = 'selection' | 'filterSelection';

/** An item's title as the panel names it, in quotes. */
type Named = (item: string) => string;

/**
 * What a compile of the group that the project starts from warns of, and why it stops, if it does.
 * Where that group is the current selection with no items, or the contents filter goes by the
 * selection, it compiles nothing and gives which of them does. No file says what the binder has
 * selected.
 */
async function compiled(
  { project, documents }: KeptVersion,
  open: OpenProject,
): Promise<Finding[] | BySelection> {
  const { check } = open.proposals.words;
  const request = await open.proposals.compileRequest(project);
  if (request === undefined) {
    return [];
  }
  const warnings: CompileWarning[] = [];
  const found = async (): Promise<Finding[]> =>
    (await open.proposals.warned(warnings, { project, documents }, open)).map(({ message }) => ({
      key: message,
      words: check.warns({ message }),
    }));
  try {
    const read = { ...(await readModel(project, request)), documents, language: open.language };
    const model = { ...open.proposals.withOutsideFiles(read, open, warnings), project };
    const graph = await readGrimSpecGraph(project);
    const group = startGroup(graph, project);
    if (group.kind === 'selection' && group.ids.length === 0) {
      return 'selection';
    }
    const taken = graph === undefined ? model : compiledBy(model, withoutPreNodes(graph));
    if (taken.settings.filter?.field === 'selection') {
      return 'filterSelection';
    }
    await compileModel(taken, {
      onWarning(warning) {
        // A file from outside the project is there, so it is no problem of the proposal.
        if (warning.outsideFiles === undefined) {
          warnings.push(warning);
        }
      },
      group,
    });
  } catch (failed) {
    if (isFailedRead(failed)) {
      throw failed;
    }
    // A compile that stops only warns, as the person still decides the proposal.
    const reason = reasonOf(failed);
    return [...(await found()), { key: reason, words: check.stops({ reason }) }];
  }
  return await found();
}

/**
 * Each node of some markup, and each node inside a link or a note of it.
 *
 * @yields A node, before the nodes inside it.
 */
function* nodesOf(nodes: MarkupNode[]): Generator<MarkupNode> {
  for (const node of nodes) {
    yield node;
    if ('content' in node) {
      yield* nodesOf(node.content);
    }
  }
}

/**
 * Each node of a document's text and of its comments.
 *
 * @yields A node of the text, then of each comment.
 */
function* documentNodes(document: DocumentText): Generator<MarkupNode> {
  for (const { content } of document.paragraphs) {
    yield* nodesOf(content);
  }
  for (const { text } of document.comments) {
    yield* documentNodes(text);
  }
}

/** The links of an item's text and notes that go to an item or a comment that is not there. */
async function brokenLinks(
  { documents }: ProjectVersion,
  item: string,
  ids: Set<string>,
  named: Named,
  words: CheckWords,
): Promise<Finding[]> {
  const broken: Finding[] = [];
  for (const part of ['content', 'notes'] as const) {
    const document = await documents.promises.text(item, part);
    const comments = new Set(document.comments.map(({ id }) => id));
    for (const node of documentNodes(document)) {
      if (node.kind !== 'link') {
        continue;
      }
      const { target } = node;
      if (target.kind === 'document' && !ids.has(target.id)) {
        broken.push({
          key: `link\u0000${item}\u0000${target.id}`,
          words: words.linkDocument({ item: named(item) }),
        });
      }
      if (target.kind === 'comment' && !comments.has(target.id)) {
        broken.push({
          key: `comment\u0000${item}\u0000${target.id}`,
          words: words.linkComment({ item: named(item) }),
        });
      }
    }
  }
  return broken;
}

/** The bookmarks of an item, or of the project, that go to an item that is not in the binder. */
function brokenBookmarks(
  bookmarks: Bookmark[],
  ids: Set<string>,
  owner: string,
  words: string,
): Finding[] {
  return bookmarks.flatMap(({ binderId }) =>
    binderId === undefined || ids.has(binderId)
      ? []
      : [{ key: `bookmark\u0000${owner}\u0000${binderId}`, words }],
  );
}

/** Every link and bookmark of a version that goes to something that is not there. */
async function unresolved(
  version: ProjectVersion,
  named: Named,
  words: CheckWords,
): Promise<Finding[]> {
  const items = flatten(version.project.binder);
  const ids = new Set(items.map(({ id }) => id));
  const broken = brokenBookmarks(
    version.project.projectBookmarks ?? [],
    ids,
    '',
    words.bookmark({ whose: words.theProject }),
  );
  for (const { id, bookmarks } of items) {
    broken.push(
      ...(await brokenLinks(version, id, ids, named, words)),
      ...brokenBookmarks(bookmarks, ids, id, words.bookmark({ whose: named(id) })),
    );
  }
  return broken;
}

/** Each placeholder of a document's text, as written. */
const placeholdersIn = (document: DocumentText) =>
  [...documentNodes(document)].flatMap((node) =>
    node.kind === 'placeholder' ? [placeholderText(node)] : [],
  );

/** The placeholders of the text that the proposal changes, which the change takes out. */
async function lostPlaceholders(
  open: OpenProject,
  merged: ProjectVersion,
  edits: ProjectEdit[],
  named: Named,
): Promise<Finding[]> {
  const found: Finding[] = [];
  for (const edit of edits) {
    if (edit.kind !== 'document') {
      continue;
    }
    const left = placeholdersIn(await merged.documents.promises.text(edit.item, edit.part));
    const held = placeholdersIn(await open.documents.promises.text(edit.item, edit.part));
    const lost = held.filter((placeholder) => {
      const at = left.indexOf(placeholder);
      if (at !== -1) {
        left.splice(at, 1);
      }
      return at === -1;
    });
    for (const placeholder of new Set(lost)) {
      found.push({
        key: `placeholder\u0000${edit.item}\u0000${edit.part}\u0000${placeholder}`,
        words: open.proposals.words.check.placeholder({ item: named(edit.item), placeholder }),
      });
    }
  }
  return found;
}

/** What a version holds that is wrong. */
interface Wrong {
  /** What its compile says, or what takes the selection, where nothing says which documents that is. */
  compile: Finding[] | BySelection;
  /** Its links and bookmarks that go to nothing. */
  links: Finding[];
}

/**
 * What a version holds that is wrong. The look at the links waits for every document, so the
 * compile, which cannot wait, has each one. A read that fails stops the check, and never reads as a
 * compile that stops.
 */
async function wrongIn(version: KeptVersion, open: OpenProject, named: Named): Promise<Wrong> {
  const links = await unresolved(version, named, open.proposals.words.check);
  return { compile: await compiled(version, open), links };
}

/** What a version holds that is wrong and another does not. */
function onlyIn(now: Finding[], was: Finding[]): Finding[] {
  const before = new Set(was.map(({ key }) => key));
  return now.filter(({ key }) => !before.has(key));
}

/** What only the later compile finds, or what takes the selection on either side. */
function comparedCompiles(was: Wrong['compile'], now: Wrong['compile']): Wrong['compile'] {
  if (typeof was === 'string') {
    return was;
  }
  return typeof now === 'string' ? now : onlyIn(now, was);
}

/**
 * What the proposal breaks, in plain words, each once: what the project as the proposal would
 * leave it holds that is wrong, and the project as it stands does not. It compares the compiles only
 * where it knows which documents both take.
 */
export async function checkedProposal(
  open: OpenProject,
  merged: KeptVersion,
  edits: ProjectEdit[],
): Promise<ProposalCheck> {
  const titles = await shownTitles(open, merged);
  const named: Named = (item) => open.proposals.words.quoted({ title: titles.get(item)! });
  const was = await wrongIn(open, open, named);
  const now = await wrongIn(merged, open, named);
  const compile = comparedCompiles(was.compile, now.compile);
  const lost = await lostPlaceholders(open, merged, edits, named);
  const isCompared = typeof compile !== 'string';
  const found = [...(isCompared ? compile : []), ...onlyIn(now.links, was.links), ...lost];
  return {
    problems: [...new Set(found.map(({ words }) => words))],
    ...(isCompared ? {} : { notCompiled: open.proposals.words.check[compile] }),
  };
}
