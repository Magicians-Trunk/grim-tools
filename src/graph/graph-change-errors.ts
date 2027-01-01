/** The changes that a compile graph refuses. */

/** Gives the name of a node by its ID, as a sentence names it. */
export type NodeNaming = (id: string) => string;

/** Names each node by its ID, as the commands do. */
export const byId: NodeNaming = (id) => id;

/**
 * A change that the graph cannot take as it is, such as a move to a node in another group. Its message
 * names each node by its ID.
 */
export class GraphChangeError extends Error {
  readonly #reason: (nameOf: NodeNaming) => string;

  constructor(reason: string | ((nameOf: NodeNaming) => string)) {
    const told = typeof reason === 'string' ? () => reason : reason;
    super(told(byId));
    this.name = 'GraphChangeError';
    this.#reason = told;
  }

  /** The reason, with each node named as the caller names it. */
  told(nameOf: NodeNaming): string {
    return this.#reason(nameOf);
  }
}

/** The graph names no node with the ID that a change gives. */
export class MissingNodeError extends GraphChangeError {
  /** The ID that names no node. */
  readonly node: string;

  constructor(node: string) {
    super(`The compile graph has no node with the ID "${node}".`);
    this.name = 'MissingNodeError';
    this.node = node;
  }
}

/** The graph names no wire with the ID that a change gives. */
export class MissingWireError extends GraphChangeError {
  /** The ID that names no wire. */
  readonly wire: string;

  constructor(wire: string) {
    super(`The compile graph has no wire with the ID "${wire}".`);
    this.name = 'MissingWireError';
    this.wire = wire;
  }
}
