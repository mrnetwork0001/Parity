import { serve } from "@hono/node-server";
import { createGatewayApp } from "./app.js";

const port = Number(process.env.X402_GATEWAY_PORT ?? 4020);
const { app, flush } = createGatewayApp();

/**
 * Behind a TLS-terminating proxy (nginx, a PaaS router) the request reaches Node as http://, and the x402
 * resource URL in every 402 would say http://. Trust the proxy's X-Forwarded-Proto for the scheme only.
 */
function withForwardedProto(req: Request): Request {
  if (req.headers.get("x-forwarded-proto") !== "https" || !req.url.startsWith("http:")) return req;
  const url = `https:${req.url.slice("http:".length)}`;
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(url, { method: req.method, headers: req.headers, body: hasBody ? req.body : undefined, ...(hasBody ? { duplex: "half" } : {}) } as RequestInit);
}

const server = serve({ fetch: (req, env) => app.fetch(withForwardedProto(req), env), port }, (info) => {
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
