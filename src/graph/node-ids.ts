/**
 * The IDs of the boxes that a frame holds one of for each thing: a section type, a layout or a style
 * of the project, or a rule of the ingest. The ID names the thing.
 */

/** The types of the boxes whose IDs name what they are for. */
export type NamedBox = 'section-type' | 'layout' | 'style' | 'rule';

/** What the ID of a box of this type starts with, before the name of what it is for. */
export const boxPrefix = (type: NamedBox) => `${type}:`;

/** The ID of the box of one section type, by the section type's ID. */
export const sectionTypeNodeId = (sectionType: string) =>
  `${boxPrefix('section-type')}${sectionType}`;

/** The ID of the box of one layout, by the layout's ID. */
export const layoutNodeId = (layout: string) => `${boxPrefix('layout')}${layout}`;

/** The ID of the box of one style, by the style's name. */
export const styleNodeId = (style: string) => `${boxPrefix('style')}${style}`;

/** The ID of the box of one rule of the ingest, by the rule's ID. */
export const ruleNodeId = (rule: string) => `${boxPrefix('rule')}${rule}`;

/** What a box is for, by its ID: the ID of a section type, a layout or a rule, or a style's name. */
export const namedBy = (type: NamedBox, id: string) => id.slice(boxPrefix(type).length);

/**
 * The rule that a box of the Ingest tab is for.
 *
 * @param id - The box's ID.
 * @returns The rule's ID, or nothing for the ID of any other box.
 */
export const ruleOfNode = (id: string): string | undefined =>
  id.startsWith(boxPrefix('rule')) ? namedBy('rule', id) : undefined;
