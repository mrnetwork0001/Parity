import { createPublicClient, createWalletClient, getAddress, http, parseEventLogs, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { DEFAULT_RPC_URLS, ERC8004_IDENTITY_REGISTRIES } from "./constants.js";
import { ERC8004_IDENTITY_ABI, validateRegistrationFile } from "./erc8004.js";
import { formatEnsip25Key } from "./mandate.js";
import { isDryRun, log, runScript } from "./cli.js";

/**
 * ens:register-erc8004 [--dry-run]: mint the agent in the ERC-8004 IdentityRegistry and print the agentId.
 *
 * Env: ERC8004_CHAIN_ID (default 1 = Ethereum mainnet; 11155111 Sepolia; 296 Hedera testnet),
 *      ERC8004_RPC_URL (default per chain), ERC8004_REGISTRY_ADDRESS (default per chain),
 *      ERC8004_PRIVATE_KEY (falls back to ENS_OWNER_PRIVATE_KEY), ERC8004_AGENT_URI
 *      (default `${X402_GATEWAY_URL}/agent.json`), ENS_OWNER_ADDRESS for --dry-run.
 * The agentURI MUST resolve to an ERC-8004 registration-v1 file (see ens:agent-json).
 */
runScript(async () => {
  const env = process.env;
  const dryRun = isDryRun();
  const chainId = Number(env.ERC8004_CHAIN_ID ?? 1);
  const registry = (env.ERC8004_REGISTRY_ADDRESS || ERC8004_IDENTITY_REGISTRIES[chainId]) as Address | undefined;
  if (!registry) throw new Error(`No known ERC-8004 IdentityRegistry on chain ${chainId}; set ERC8004_REGISTRY_ADDRESS`);
  const rpcUrl = env.ERC8004_RPC_URL ?? (chainId === 1 ? env.ENS_RPC_URL : undefined) ?? DEFAULT_RPC_URLS[chainId];
  if (!rpcUrl) throw new Error(`Set ERC8004_RPC_URL for chain ${chainId}`);
  const gw = env.X402_GATEWAY_URL?.replace(/\/+$/, "");
  const agentURI = env.ERC8004_AGENT_URI ?? (gw ? `${gw}/agent.json` : undefined);
  if (!agentURI) throw new Error("Set X402_GATEWAY_URL or ERC8004_AGENT_URI");

  const chain = { id: chainId, name: `evm-${chainId}`, nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } };
  const client = createPublicClient({ chain, transport: http(rpcUrl, { timeout: 20_000 }) });
  const code = await client.getCode({ address: registry });
  if (!code || code === "0x") throw new Error(`No contract at ${registry} on chain ${chainId}`);

  if (/localhost|127\.0\.0\.1/.test(agentURI)) log(`WARNING: agentURI ${agentURI} is local: other agents cannot fetch it. Use a public URL.`);
  try {
    const res = await fetch(agentURI, { signal: AbortSignal.timeout(5_000) });
    const problems = validateRegistrationFile(await res.json());
    if (problems.length) log(`WARNING: ${agentURI} is not a valid ERC-8004 registration-v1 file: ${problems.join("; ")}. Serve the output of ens:agent-json there.`);
    else log(`agentURI ${agentURI} looks like a valid registration-v1 file`);
  } catch (err) {
    log(`WARNING: could not fetch ${agentURI}: ${(err as Error).message}`);
  }

  const key = (env.ERC8004_PRIVATE_KEY ?? env.ENS_OWNER_PRIVATE_KEY) as Hex | undefined;
  const account = key ? privateKeyToAccount(key) : null;
  const sender = account?.address ?? (env.ENS_OWNER_ADDRESS ? getAddress(env.ENS_OWNER_ADDRESS) : undefined);
  if (!sender) throw new Error("Set ERC8004_PRIVATE_KEY / ENS_OWNER_PRIVATE_KEY (or ENS_OWNER_ADDRESS with --dry-run)");

  const { result: predictedId, request } = await client.simulateContract({
    account: account ?? sender,
    address: registry,
    abi: ERC8004_IDENTITY_ABI,
    functionName: "register",
    args: [agentURI],
  });
  log(`chain=${chainId} registry=${registry} sender=${sender} agentURI=${agentURI} simulatedAgentId=${predictedId}`);
  let agentId = predictedId;
  if (dryRun || !account) {
    log("[dry-run] register(agentURI) not sent");
  } else {
    const wallet = createWalletClient({ account, chain, transport: http(rpcUrl) });
    const hash = await wallet.writeContract({ ...request, account });
    log(`register tx=${hash}`);
    const receipt = await client.waitForTransactionReceipt({ hash });
    const [ev] = parseEventLogs({ abi: ERC8004_IDENTITY_ABI, eventName: "Registered", logs: receipt.logs });
    if (!ev) throw new Error("Registered event not found");
    agentId = ev.args.agentId;
  }
  log(dryRun ? "Would add to .env:" : "Add to .env:");
  console.log(`ERC8004_CHAIN_ID=${chainId}`);
  console.log(`ERC8004_REGISTRY_ADDRESS=${registry}`);
  console.log(`ERC8004_AGENT_ID=${agentId}`);
  log(`ENSIP-25 key to set (ens:set-mandate activate / ens:publish): ${formatEnsip25Key(chainId, registry, agentId.toString())}`);
});
