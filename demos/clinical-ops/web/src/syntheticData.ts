import { ROW_WIDTH } from "./model.ts";

export function generateSyntheticRecords(size: number, seed: number): Uint32Array {
  const rows = new Uint32Array(size * ROW_WIDTH);
  let state = seed >>> 0;
  if (state === 0) {
    state = 0x6d2b79f5;
  }

  function nextRandom(): number {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  }

  for (let index = 0; index < size; index += 1) {
    const offset = index * ROW_WIDTH;
    const roll = nextRandom() % 100;
    let status: number;
    if (roll < 13) {
      status = 0;
    } else if (roll < 58) {
      status = 1;
    } else if (roll < 75) {
      status = 2;
    } else if (roll < 95) {
      status = 3;
    } else {
      status = 4;
    }

    rows[offset] = 10_000 + index;
    rows[offset + 1] = nextRandom() % 24;
    rows[offset + 2] = nextRandom() % 6;
    rows[offset + 3] = status;
    rows[offset + 4] = nextRandom() % 26;
    rows[offset + 5] =
      status === 1 || status === 3 || status === 4
        ? 65 + (nextRandom() % 36)
        : 0;
  }

  return rows;
}
