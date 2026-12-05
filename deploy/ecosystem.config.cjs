// pm2 processes for Parity. Ports chosen to avoid the other apps on this host.
module.exports = {
  apps: [
    {
      name: "parity-web",
      cwd: "/opt/parity/apps/web",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3140 -H 127.0.0.1",
      env: { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" },
      max_memory_restart: "600M",
    },
    {
      name: "parity-gateway",
      cwd: "/opt/parity/apps/x402-gateway",
      script: "dist/index.js",
      node_args: "--env-file=../../.env",
      env: { NODE_ENV: "production" },
      max_memory_restart: "400M",
    },
    {
      // Plain node with an absolute path: the agent starts only when it is the main module, which pm2's wrapper hides.
      name: "parity-agent",
      cwd: "/opt/parity/apps/agent",
      script: "node",
      interpreter: "none",
      args: "--env-file=/opt/parity/.env /opt/parity/apps/agent/dist/index.js",
      env: { NODE_ENV: "production" },
      max_memory_restart: "500M",
      restart_delay: 10000,
    },
  ],
};
