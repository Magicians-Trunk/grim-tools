/**
 * The plain links of compiled pages to files that no page writes any more, with their images, their
 * link reference definitions and the addresses in their HTML. A link to an item takes the
 * item's new file at each compile. An address that someone typed, or that an ingest took in, stays as
 * it is, so it breaks once its file goes.
 */
import * as path from 'pathe';
import { markdownTree, namedDefinition, namesFile } from 'scriv-tools';

/** A link of a page to a file, as an address. Each path is from the folder of the compile. */
export interface PlainLink {
  /** The page that holds the link. */
  page: string;
  /** The file that it goes to. */
  file: string;
  /** The link, the image, the link reference definition or the HTML tag, as the page has it. */
  source: string;
}

/** A node of a page's Markdown. */
type PageNode =
  | ReturnType<typeof markdownTree>
  | ReturnType<typeof markdownTree>['children'][number];

/** A piece of a page that gives an address. */
type Addressed = Pick<PlainLink, 'source'> & { address: string };

/** A tag of HTML with no backslash before it, and its attributes, whose values can hold a `>`. */
const TAG = /(?<!\\)<[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi;

/** An attribute of a tag that gives an address, with its value in quotes or bare. */
const ADDRESS =
  /\s(?:href|src)\s*=\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<bare>[^\s"'>]+))/gi;

/** The addresses that the tags of a piece of HTML give. */
const inHtml = (html: string): Addressed[] =>
  [...html.matchAll(TAG)].flatMap(([source]) =>
    [...source.matchAll(ADDRESS)].map(({ groups }) => {
      const { double, single, bare } = groups!;
      return { source, address: (double ?? single ?? bare)! };
    }),
  );

/**
 * The addresses under a node, in order. A link or an image that takes its address from a definition
 * gives none, since the definition has it.
 */
function addressesIn(node: PageNode, text: string): Addressed[] {
  if (node.type === 'html') {
    return inHtml(node.value);
  }
  // The parser reads a tag as text where a bare value holds a `/`, and a browser reads the tag.
  if (node.type === 'text') {
    return inHtml(text.slice(node.position!.start.offset, node.position!.end.offset));
  }
  const under = 'children' in node ? node.children.flatMap((each) => addressesIn(each, text)) : [];
  const isOwn =
    node.type === 'definition' ||
    ((node.type === 'link' || node.type === 'image') && namedDefinition(node) === undefined);
  if (!isOwn) {
    return under;
  }
  const { start, end } = node.position!;
  return [{ source: text.slice(start.offset, end.offset), address: node.url }, ...under];
}

/** An address that starts with a scheme, a `/`, a `#` or a `?` goes to no file by its path from the page. */
const NOT_A_PATH = /^(?:[a-z][\w+.-]*:|[#/?])/i;

/** The file that an address goes to from a page, or none where it goes to no file of the folder. */
function fileOf(page: string, address: string): string | undefined {
  if (NOT_A_PATH.test(address)) {
    return undefined;
  }
  const file = address.replace(/[#?].*$/s, '');
  try {
    return path.join(path.dirname(page), decodeURIComponent(file));
  } catch {
    // aislop-ignore-next-line ai-slop/hidden-fallback -- a `%` that encodes nothing stands for itself
    return path.join(path.dirname(page), file);
  }
}

/**
 * Each plain link of some pages to one of these files, in the order of the pages.
 *
 * @param pages - What a compile wrote, by path. A file that is no Markdown has no link.
 * @param files - The files that no page writes any more.
 */
export function plainLinksTo(
  pages: ReadonlyMap<string, string | Uint8Array>,
  files: readonly string[],
): PlainLink[] {
  const wanted = new Set(files);
  return [...pages].flatMap(([page, content]) => {
    if (!namesFile(page)) {
      return [];
    }
    const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
    return addressesIn(markdownTree(text), text).flatMap(({ source, address }) => {
      const file = fileOf(page, address);
      return file !== undefined && wanted.has(file) ? [{ page, file, source }] : [];
    });
  });
}
