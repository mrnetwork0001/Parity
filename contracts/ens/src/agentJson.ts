import "./env.js";
import { ERC8004_IDENTITY_REGISTRIES } from "./constants.js";
import { buildErc8004Registration } from "./erc8004.js";

/**
 * ens:agent-json: print the ERC-8004 registration-v1 file for this agent (serve it at the agentURI,
 * e.g. `${X402_GATEWAY_URL}/agent.json`). Includes the ENS service entry so ERC-8004 clients can
 * find the ENS name and verify it with ENSIP-25.
 */
const env = process.env;
const chainId = Number(env.ERC8004_CHAIN_ID ?? 1);
const registry = env.ERC8004_REGISTRY_ADDRESS || ERC8004_IDENTITY_REGISTRIES[chainId];
const gw = env.X402_GATEWAY_URL?.replace(/\/+$/, "");
const doc = buildErc8004Registration({
  name: env.PARITY_AGENT_NAME ?? "Parity",
  description:
    env.PARITY_AGENT_DESCRIPTION ??
    "Parity: autonomous LP risk agent on Hedera. Sells LVR/toxicity risk quotes and rebalance plans to other agents over x402.",
  image: env.PARITY_AVATAR_URL,
  ensName: env.ENS_SUBNAME,
  webUrl: env.PARITY_WEB_URL ?? gw,
  mcpUrl: env.PARITY_MCP_URL,
  a2aUrl: env.PARITY_A2A_URL,
  x402Url: env.PARITY_X402_ENDPOINT ?? gw,
  registration: env.ERC8004_AGENT_ID && registry ? { chainId, registry, agentId: env.ERC8004_AGENT_ID } : null,
});
console.log(JSON.stringify(doc, null, 2));
