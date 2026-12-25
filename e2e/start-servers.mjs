/**
 * Prepares the browser tests: a fresh test database with the sample data, the
 * API on port 4000 and the built website on 4173. No blockchain is needed.
 */
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { prepareTestDatabase } from "../db/test-database.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const bin = (path) => fileURLToPath(new URL(`../node_modules/${path}`, import.meta.url));

const env = {
  ...process.env,
  DATABASE_URL: await prepareTestDatabase(),
  PORT: "4000",
  HOST: "127.0.0.1",
  CORS_ORIGIN: "http://127.0.0.1:4173",
  WS_POLL_MS: "200",
  VITE_API_URL: "http://127.0.0.1:4000/api",
};

// Started with node directly: npm and npx are .cmd files on Windows, which spawn can't run.
const vite = (...args) => [bin("vite/bin/vite.js"), ...args, "--config", "web/vite.config.ts", "web"];
const build = spawnSync(process.execPath, vite("build"), { cwd: root, env, stdio: "inherit" });
if (build.status !== 0) throw new Error("the website did not build");

const servers = [];
const stop = (code) => {
  for (const server of servers) server.kill();
  process.exit(code);
};
const start = (args) => {
  const server = spawn(process.execPath, args, { cwd: root, env, stdio: "inherit" });
  server.on("exit", () => stop(1));
  servers.push(server);
};
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));

// The tests begin as soon as the website answers, so the API has to be ready before it.
start([bin("tsx/dist/cli.mjs"), "api/src/server.ts"]);
const ready = () => fetch(`${env.VITE_API_URL}/status`).then((answer) => answer.ok, () => false);
while (!(await ready())) await new Promise((resolve) => setTimeout(resolve, 200));
start(vite("preview"));
