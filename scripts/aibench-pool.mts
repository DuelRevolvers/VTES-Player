/**
 * A small process pool for the bench (`--workers`).
 *
 * Child processes rather than worker threads: `fork` passes this process's
 * `execArgv` on, so the child gets the same tsx loader and reads TypeScript
 * exactly as the parent does, on Windows too.
 *
 * Units are handed out one at a time, because games differ a lot in length.
 * Results come back in UNIT order, whichever worker finished first. Any
 * worker failing rejects the whole run: a partial result would be a smaller
 * sample wearing a full run's label.
 */

import { fork, type ChildProcess } from "node:child_process";

/** Set in a worker's environment, so the script knows which side it is. */
export const WORKER_ENV = "AIBENCH_WORKER";

type Reply<R> = { unit: number; result: R } | { unit: number; error: string };

export function runPool<R>(
  script: string,
  argv: string[],
  units: number,
  workers: number,
): Promise<R[]> {
  return new Promise((resolve, reject) => {
    const results = new Array<R>(units);
    const children: ChildProcess[] = [];
    let next = 0;
    let done = 0;
    let settled = false;
    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      // Only the processes this pool started.
      for (const c of children) c.kill();
      if (error) reject(error);
      else resolve(results);
    };
    if (units === 0) return finish();

    for (let w = 0; w < Math.min(workers, units); w++) {
      const child = fork(script, argv, { env: { ...process.env, [WORKER_ENV]: "1" } });
      children.push(child);
      const give = (): void => {
        if (next < units) child.send(next++);
      };
      child.on("message", (m) => {
        const reply = m as Reply<R>;
        if ("error" in reply) {
          return finish(new Error(`bench worker failed on unit ${reply.unit}: ${reply.error}`));
        }
        results[reply.unit] = reply.result;
        if (++done === units) finish();
        else give();
      });
      child.on("error", (e) => finish(new Error(`bench worker failed: ${e.message}`)));
      // Every exit before the pool has finished is a failure, a clean one
      // included: nobody asked it to leave.
      child.on("exit", (code, signal) =>
        finish(new Error(`bench worker exited early (code ${code}, signal ${signal})`)),
      );
      give();
    }
  });
}

/** The worker side: answer each unit number with `play(unit)`. */
export function serveUnits<R>(play: (unit: number) => R): void {
  process.on("message", (m) => {
    const unit = m as number;
    let reply: Reply<R>;
    try {
      reply = { unit, result: play(unit) };
    } catch (e) {
      reply = { unit, error: e instanceof Error ? (e.stack ?? e.message) : String(e) };
    }
    process.send!(reply);
  });
  // The parent has gone, so there is nobody to play for.
  process.on("disconnect", () => process.exit(0));
}
