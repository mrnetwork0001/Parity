import { parseAbi, type Address } from "viem";
import { formatErc8004AgentRegistry } from "./mandate.js";

/**
 * ERC-8004 Trustless Agents (Draft): https://eips.ethereum.org/EIPS/eip-8004
 * IdentityRegistry = ERC-721 + URIStorage; agentId = tokenId; agentURI = tokenURI and MUST resolve to
 * the registration file below. Registries: see ERC8004_IDENTITY_REGISTRIES in constants.ts.
 */
export const ERC8004_IDENTITY_ABI = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getAgentWallet(uint256 agentId) view returns (address)",
  "function getMetadata(uint256 agentId, string metadataKey) view returns (bytes)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

export const ERC8004_REGISTRATION_TYPE = "https://eips.ethereum.org/EIPS/eip-8004#registration-v1";

export interface Erc8004Service {
  name: string;
  endpoint: string;
  version?: string;
  [k: string]: unknown;
}

export interface Erc8004RegistrationFile {
  type: string;
  name: string;
  description: string;
  image?: string;
  services: Erc8004Service[];
  x402Support: boolean;
  active: boolean;
  registrations: Array<{ agentId: number | string; agentRegistry: string }>;
  supportedTrust?: string[];
}

export interface RegistrationFileInput {
  name: string;
  description: string;
  image?: string;
  ensName?: string;
  webUrl?: string;
  mcpUrl?: string;
  a2aUrl?: string;
  x402Url?: string;
  active?: boolean;
  registration?: { chainId: number; registry: Address | string; agentId: string } | null;
}

/**
 * Build an ERC-8004 registration-v1 file. The ENS service entry (`{ name: "ENS", endpoint: <name> }`)
 * is what lets an ERC-8004 client find the ENS name and then verify it via ENSIP-25.
 * Serve this JSON at the agentURI (e.g. `${X402_GATEWAY_URL}/agent.json`).
 */
export function buildErc8004Registration(input: RegistrationFileInput): Erc8004RegistrationFile {
  const services: Erc8004Service[] = [];
  if (input.webUrl) services.push({ name: "web", endpoint: input.webUrl });
  if (input.a2aUrl) services.push({ name: "A2A", endpoint: input.a2aUrl });
  if (input.mcpUrl) services.push({ name: "MCP", endpoint: input.mcpUrl });
  if (input.ensName) services.push({ name: "ENS", endpoint: input.ensName, version: "v1" });
  // "x402" is not one of the spec's example service names; the spec allows any number/type of endpoints.
  if (input.x402Url) services.push({ name: "x402", endpoint: input.x402Url });
  const registrations = input.registration
    ? [
        {
          agentId: /^\d+$/.test(input.registration.agentId) ? Number(input.registration.agentId) : input.registration.agentId,
          agentRegistry: formatErc8004AgentRegistry(input.registration.chainId, input.registration.registry),
        },
      ]
    : [];
  return {
    type: ERC8004_REGISTRATION_TYPE,
    name: input.name,
    description: input.description,
    ...(input.image ? { image: input.image } : {}),
    services,
    x402Support: !!input.x402Url,
    active: input.active ?? true,
    registrations,
  };
}

/** Light validation of a fetched agentURI document against the registration-v1 shape. */
export function validateRegistrationFile(doc: unknown): string[] {
  const problems: string[] = [];
  if (!doc || typeof doc !== "object") return ["not a JSON object"];
  const d = doc as Record<string, unknown>;
  if (d.type !== ERC8004_REGISTRATION_TYPE) problems.push(`type must be "${ERC8004_REGISTRATION_TYPE}"`);
  for (const k of ["name", "description"]) if (typeof d[k] !== "string") problems.push(`missing string field "${k}"`);
  if (!Array.isArray(d.services)) problems.push('missing "services" array');
  return problems;
}
