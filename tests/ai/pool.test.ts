/** The bench's process pool (scripts/aibench-pool.mts). */

import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runPool } from "../../scripts/aibench-pool.mts";

const stub = fileURLToPath(new URL("./pool-stub.mts", import.meta.url));
const pool = (argv: string[], workers: number) => runPool<number>(stub, argv, 5, workers);

// The stub is TypeScript, so its process needs the tsx loader.
beforeEach(() => vi.stubEnv("NODE_OPTIONS", "--import tsx"));
afterEach(() => vi.unstubAllEnvs());

describe("the process pool", () => {
  it("gives identical results, in unit order, on 1 worker and on 3", async () => {
    const one = await pool([], 1);
    expect(one).toEqual([0, 1, 4, 9, 16]);
    expect(await pool([], 3)).toEqual(one);
  }, 20_000);

  it("rejects the run when a worker fails", async () => {
    await expect(pool(["fail"], 3)).rejects.toThrow(/failed on unit 2: Error: boom/);
  }, 20_000);
});
