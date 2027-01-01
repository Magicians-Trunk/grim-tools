/** How a node of a compile graph runs back, and the reasons why a part of it cannot. */
import type { NoWayBack, StepRunsBack } from 'scriv-tools';

/** A node that runs a person's own tool, which only runs forward. */
export interface OwnToolNoWayBack {
  /** Always `own-tool`. */
  reason: 'own-tool';
}

/** A node that makes a Scrivener project, which only runs forward. */
export interface MakesProjectNoWayBack {
  /** Always `makes-project`. */
  reason: 'makes-project';
}

/** The style for captions, which writes text only at a table or an image. */
export interface CaptionNoWayBack {
  /** Always `caption-unmarked`. */
  reason: 'caption-unmarked';
  /** The style's name. */
  style: string;
}

/** A setting of one box that loses a part of what the box writes. */
export interface BoxNoWayBack {
  /**
   * `heading-level`: a title's hashes come from its place in the binder or from the layout.
   * `title-case`: the layout writes titles in capitals or small letters. `uppercased-words`: it
   * writes the first words of the text in capitals. `blank-line-text`: it writes a text in place of
   * each empty line. `text-style`: it puts text in no style in a style of its own. `separator`: a
   * text goes between two sections. `document-suffix`: a text goes at the end of the file.
   * `subtitles`: the layouts write a subtitle before each part. `placeholder-titles`: they write a
   * title for a document that has none. `looks-left-out`: bold and italics stay out. `looks-unmarked`:
   * underline and strikethrough have no mark. `tables-as-text`: a table and a list are paragraphs.
   * `joined-cell`: the paragraphs of a table cell are one line. `image`: an image is a name and a
   * file that no edit of the text changes. `links-as-words`: a link is its words alone.
   * `title-links`: a link to a document takes its title's prefix and suffix. `kept-annotations` and
   * `kept-comments`: the text holds them with no mark. `counts`: the step counts words.
   * `contents-list`: the step makes the table of contents.
   */
  reason:
    | 'heading-level'
    | 'title-case'
    | 'uppercased-words'
    | 'blank-line-text'
    | 'text-style'
    | 'separator'
    | 'document-suffix'
    | 'subtitles'
    | 'placeholder-titles'
    | 'looks-left-out'
    | 'looks-unmarked'
    | 'tables-as-text'
    | 'joined-cell'
    | 'image'
    | 'links-as-words'
    | 'title-links'
    | 'kept-annotations'
    | 'kept-comments'
    | 'counts'
    | 'contents-list';
}

/** Why a part of what a node writes cannot run back to the project. */
export type NodeNoWayBack =
  | NoWayBack
  | OwnToolNoWayBack
  | MakesProjectNoWayBack
  | CaptionNoWayBack
  | BoxNoWayBack;

/** Whether a node runs back, and why not, for each part of it that cannot. */
export interface NodeRunsBack extends Pick<StepRunsBack, 'runsBack'> {
  /** Why each part that cannot run back cannot, in the order of the node's settings. */
  noWayBack: NodeNoWayBack[];
}
