import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
/** Optional real-Postgres proof. Unix socket is restricted to this task's temporary
 * cluster. Ignores PGHOST, PGPORT and all production connection URLs. */
export async function isolatedPaymentPostgres(socket: string) {
  if (!socket.startsWith("/private/tmp/tracekit-shared-payment-pg-") || !/^\/private\/tmp\/[a-zA-Z0-9_-]+$/.test(socket)) throw new Error("isolated_payment_test_socket_required");
  const database = `payment_proof_${randomUUID().replaceAll("-", "")}`;
  let role: string | null = null;
  async function sql(command: string, db = database) {
    return new Promise<string>((resolve, reject) => {
      const child = spawn("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", "55439", "-d", db], { env: { NODE_ENV: "test", PATH: process.env.PATH, HOME: process.env.HOME, PGOPTIONS: "-c client_min_messages=warning" } });
      let output = "", error = "";
      child.stdout.on("data", value => { output += value; }); child.stderr.on("data", value => { error += value; });
      child.on("error", reject); child.on("exit", code => code === 0 ? resolve(output.trim()) : reject(new Error(error.trim())));
      child.stdin.end((role && db === database ? `SET ROLE ${role};\n` : "") + command);
    });
  }
  await sql(`CREATE DATABASE ${database};`, "postgres");
  return {
    exec: async (command: string) => {
      await sql(command);
      if (/RESET ROLE/i.test(command)) role = null;
      else if (/SET ROLE authenticated/i.test(command)) role = "authenticated";
    },
    async query<T = Record<string, unknown>>(command: string, values: unknown[] = []): Promise<{ rows: T[] }> {
      const quoted = values.map(value => value == null ? "NULL" : `'${(typeof value === "object" ? JSON.stringify(value) : String(value)).replaceAll("'", "''")}'`);
      const bound = command.replace(/\$(\d+)/g, (_, index: string) => quoted[Number(index) - 1]);
      const output = /^\s*SELECT\b/i.test(bound) ? await sql(`SELECT coalesce(json_agg(row_to_json(proof)),'[]'::json) FROM (${bound}) proof;`) : await sql(bound + ";");
      return { rows: /^\s*SELECT\b/i.test(bound) ? JSON.parse(output) as T[] : [] };
    },
    async close() { await sql(`DROP DATABASE ${database};`, "postgres"); },
  };
}
