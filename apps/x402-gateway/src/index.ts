import { serve } from "@hono/node-server";
import { createGatewayApp } from "./app.js";

const port = Number(process.env.X402_GATEWAY_PORT ?? 4020);
const { app, flush } = createGatewayApp();

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[parity-x402-gateway] listening on http://localhost:${info.port}`);
  if (!process.env.INTERNAL_SYNC_SECRET) {
    console.warn("[parity-x402-gateway] INTERNAL_SYNC_SECRET is unset: /internal/snapshot accepts loopback callers only");
  }
});

const shutdown = async (signal: string) => {
  console.log(`[parity-x402-gateway] ${signal}: flushing books`);
  await flush().catch((err) => console.error("[parity-x402-gateway] flush failed:", err));
  server.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
