// B1 (bundle BB): the production ExecuteTransaction. Each call takes its own connection from the pool and runs
// BEGIN, the function, then COMMIT, or ROLLBACK if the function throws. Two concurrent calls therefore run on two
// connections, and the row locks in execute (FOR UPDATE) really serialise them in the database. The test
// harness uses savepointTransaction instead (execute.ts) because it runs inside one outer transaction.
import type { ExecuteTransaction } from "./execute.ts";

type PoolClientLike = {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  release(): void;
};
export type PoolLike = { connect(): Promise<PoolClientLike> };

export function poolTransaction(pool: PoolLike): ExecuteTransaction {
  return async (fn) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // The original error matters more than a failed rollback on a broken connection.
      }
      throw error;
    } finally {
      client.release();
    }
  };
}
