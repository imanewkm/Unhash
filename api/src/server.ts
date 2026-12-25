import { pathToFileURL } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import type { ErrorBody } from "@unhash/shared";
import type { Config } from "./config.js";
import { loadConfig } from "./config.js";
import { createPool, type Queryable } from "./db.js";
import { ApiError, toErrorBody } from "./errors.js";
import { createRpc, type Rpc } from "./rpc.js";
import { registerAddressRoutes } from "./routes/addresses.js";
import { registerBlockRoutes } from "./routes/blocks.js";
import { registerContractRoutes } from "./routes/contracts.js";
import { registerEventRoutes } from "./routes/events.js";
import { registerSearchRoute } from "./routes/search.js";
import { registerStatusRoute } from "./routes/status.js";
import { registerTransactionRoutes } from "./routes/transactions.js";
import { registerWs } from "./ws.js";

export interface ApiDeps {
  db: Queryable;
  rpc: Rpc;
  config: Config;
}

export interface ApiInstance {
  app: FastifyInstance;
  close: () => Promise<void>;
}

export function buildApp(deps: ApiDeps): ApiInstance {
  const { db, rpc, config } = deps;
  const app = Fastify({ logger: false, trustProxy: config.trustProxy });

  void app.register(cors, { origin: config.corsOrigins });
  const ws = registerWs(app, { db, config });

  app.setErrorHandler((error: unknown, _req, reply) => {
    if (error instanceof ApiError) {
      const body: ErrorBody = toErrorBody(error);
      void reply.status(error.status).send(body);
      return;
    }
    // Give Fastify's own errors a stable code too, so the website never depends
    // on message texts.
    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    if (statusCode === 404) {
      void reply.status(404).send({ code: "NOT_FOUND", message: "route not found" });
      return;
    }
    if (statusCode >= 400 && statusCode < 500) {
      void reply.status(400).send({ code: "INVALID_INPUT", message: "invalid request" });
      return;
    }
    void reply.status(500).send({ code: "INTERNAL", message: "internal error" });
  });

  app.setNotFoundHandler((_req, reply) => {
    void reply.status(404).send({ code: "NOT_FOUND", message: "route not found" });
  });

  registerStatusRoute(app, { db, rpc });
  registerBlockRoutes(app, { db, config });
  registerTransactionRoutes(app, { db, config });
  registerAddressRoutes(app, { db, config });
  registerEventRoutes(app, { db, config });
  registerContractRoutes(app, { db });
  registerSearchRoute(app, { db, config });

  return {
    app,
    close: async () => {
      ws.close();
      await app.close();
    },
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  const rpc = createRpc(process.env.RPC_URL ?? "http://127.0.0.1:8545");
  const { app, close } = buildApp({ db: pool, rpc, config });
  const shutdown = async () => {
    await close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
  await app.listen({ port: config.port, host: config.host });
  process.stdout.write(`Unhash API on http://${config.host}:${config.port}\n`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${String(error)}\n`);
    process.exit(1);
  });
}
