import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";

// The monorepo keeps one `.env` at the root (see .env.example). Next only reads `.env` files in this
// folder, so copy the root file's NEXT_PUBLIC_* values in. Only public values: the root file also holds
// private keys, which the web app must never see. Values already set (shell, apps/web/.env*) win.
const rootEnv = resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync(rootEnv, "utf8")))) {
    if (key.startsWith("NEXT_PUBLIC_") && process.env[key] === undefined) process.env[key] = value;
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
};

export default nextConfig;
