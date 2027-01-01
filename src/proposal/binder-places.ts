/** Where the items of a binder stand, and a binder with some of them put elsewhere. */
import { flatten } from 'scriv-tools';
import type { BinderItem, Project } from 'scriv-tools';

/** An item of the binder, with the item that it is under and its place there. */
export interface PlacedItem {
  /** The binder item, with the items in it. */
  item: BinderItem;
  /** The ID of the item that it is under. None at the top of the binder. */
  parent: string | undefined;
  /** Its place among the items there, from 0. */
  index: number;
}

/** Each item of the binder, by its ID, with where it stands. */
export function placesIn(binder: BinderItem[]): Map<string, PlacedItem> {
  const places = new Map<string, PlacedItem>();
  const walk = (items: BinderItem[], parent: string | undefined) => {
    for (const [index, item] of items.entries()) {
      places.set(item.id, { item, parent, index });
      walk(item.children, item.id);
    }
  };
  walk(binder, undefined);
  return places;
}

/** An item that a step puts in the binder, and where. */
export interface ComingItem {
  /** The binder item, with the items in it. */
  item: BinderItem;
  /** The ID of the item that it goes under. */
  parent: string;
  /** The place that it takes among the items there, from 0. */
  index: number;
  /**
   * The items under the same parent on that side, in their order. The item then stands by those of
   * them that are there, as a person can have moved or merged some of them since.
   */
  beside?: readonly string[] | undefined;
}

/** Where an item goes among the items of its parent: after the nearest one that stood before it. */
function placeOf({ item, index, beside }: ComingItem, there: readonly BinderItem[]): number {
  const at = beside?.indexOf(item.id) ?? -1;
  if (!beside || at === -1) {
    return index;
  }
  const places = new Map(there.map(({ id }, place) => [id, place]));
  const before = beside.slice(0, at).findLast((id) => places.has(id));
  if (before !== undefined) {
    return places.get(before)! + 1;
  }
  const after = beside.slice(at + 1).find((id) => places.has(id));
  return after === undefined ? index : places.get(after)!;
}

/**
 * Takes out all that leaves, and then puts in all that comes, in order of place. So each index counts
 * the items that stand before it on that side. An item that says what stood beside it goes by that.
 */
export function rearranged(
  trial: Project,
  leaves: ReadonlySet<string>,
  comes: readonly ComingItem[],
): void {
  const out = new Set([...leaves, ...comes.map(({ item }) => item.id)]);
  const items = new Map(
    [...flatten(trial.binder), ...comes.map(({ item }) => item)].map((item) => [item.id, item]),
  );
  const staying = (held: BinderItem[]) => held.filter(({ id }) => !out.has(id));
  trial.binder = staying(trial.binder);
  for (const item of items.values()) {
    item.children = staying(item.children);
  }
  for (const coming of comes.toSorted((one, other) => one.index - other.index)) {
    const { children } = items.get(coming.parent)!;
    children.splice(placeOf(coming, children), 0, coming.item);
  }
}
