/** The way back from the steps of a call that stops part way. */

/** What takes each step back, in the order of the steps. */
export class StepsBack {
  private readonly steps: (() => Promise<unknown>)[] = [];

  /** Keeps what takes a step back. */
  add(step: () => Promise<unknown>) {
    this.steps.push(step);
  }

  /**
   * Takes the steps back, the last one first. Where one can't go back, the others still do.
   *
   * @returns Whether each of them went back.
   */
  async take(): Promise<boolean> {
    let isBack = true;
    for (const step of this.steps.toReversed()) {
      try {
        await step();
      } catch {
        // What stopped the call is what its caller hears, with where the project is.
        isBack = false;
      }
    }
    return isBack;
  }
}
