import { Client, WebClient } from "@hiero-ledger/sdk";

/**
 * How the agent reaches Hedera's consensus nodes.
 *  - "grpc" (default): native gRPC on the nodes' own ports (50211/50212). Right for servers and cloud hosts.
 *  - "web": gRPC-web through the HTTPS (:443) proxies the SDK ships for browsers. Use it on networks that
 *    filter the node ports (many university and corporate networks): the connection opens but no reply
 *    ever comes back, and every transaction times out with DEADLINE_EXCEEDED before it is submitted.
 */
export type HederaTransport = "grpc" | "web";

export function hederaTransport(env: NodeJS.ProcessEnv = process.env): HederaTransport {
  return env.HEDERA_TRANSPORT?.trim().toLowerCase() === "web" ? "web" : "grpc";
}

export function createHederaClient(network: "mainnet" | "testnet", transport: HederaTransport = hederaTransport()): Client {
  if (transport === "web") {
    // WebClient shares Client's API (operator, execute, receipts); only the channel differs.
    return (network === "mainnet" ? WebClient.forMainnet() : WebClient.forTestnet()) as unknown as Client;
  }
  return network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
}
