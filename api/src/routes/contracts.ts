import type { FastifyInstance } from "fastify";
import type { ContractInfo } from "@unhash/shared";
import type { Queryable } from "../db.js";
import { contractInfo } from "../mappers.js";

export function registerContractRoutes(app: FastifyInstance, deps: { db: Queryable }): void {
  const { db } = deps;

  app.get("/api/contracts", async (): Promise<ContractInfo[]> => {
    const result = await db.query(
      `SELECT address, name, abi, from_block, to_block, updated_at
         FROM contract_abis
        ORDER BY address ASC`,
    );
    return result.rows.map((row) => contractInfo(row));
  });
}
