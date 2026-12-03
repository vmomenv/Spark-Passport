import "dotenv/config";

import { createServer } from "node:http";

import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";

const config = loadConfig();
const app = createApp();
const server = createServer(app);

server.listen(config.API_PORT, () => {
  console.log(
    JSON.stringify({
      level: "info",
      message: "spark-pass-api listening",
      port: config.API_PORT,
      environment: config.NODE_ENV,
    }),
  );
});

function shutdown(signal: NodeJS.Signals): void {
  console.log(JSON.stringify({ level: "info", message: "shutting down", signal }));
  server.close((error) => {
    if (error) {
      console.error(JSON.stringify({ level: "error", message: "shutdown failed" }));
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
