import type { ScanIndex } from "./scanIndex.ts";

/** Ids of the k heaviest entries, heaviest first; one pass, for folders with many children. */
export class Heaviest {
  readonly ids: number[] = [];
  private readonly index: ScanIndex;
  private readonly limit: number;

  constructor(index: ScanIndex, limit: number) {
    this.index = index;
    this.limit = limit;
  }

  offer(id: number): void {
    const { ids, index, limit } = this;
    const weight = index.weight(id);
    if (ids.length >= limit) {
      if (limit === 0 || index.weight(ids[limit - 1]) >= weight) return;
      ids.pop();
    }
    let at = ids.length;
    while (at > 0 && index.weight(ids[at - 1]) < weight) at--;
    ids.splice(at, 0, id);
  }

  /** Makes sure an id is listed, in place of the lightest one if need be. */
  require(id: number): void {
    if (this.ids.includes(id)) return;
    if (this.ids.length >= this.limit) this.ids.pop();
    this.ids.push(id);
  }
}
