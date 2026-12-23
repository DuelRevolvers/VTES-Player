/** The worker side of the pool test in bench.test.ts. */
import { serveUnits } from "../../scripts/aibench-pool.mts";

serveUnits((unit) => {
  if (process.argv[2] === "fail" && unit === 2) throw new Error("boom");
  // Early units take longest, so they finish out of order.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, (5 - unit) * 40);
  return unit * unit;
});
