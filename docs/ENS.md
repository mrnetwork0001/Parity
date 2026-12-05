# Parity on ENS

Parity is an autonomous LP risk agent on Hedera. It sells risk quotes to other agents over x402. Its
identity, discovery data, payment preferences, risk limits and kill-switch all live on one ENS name,
for example `desk.parity-vault.eth`. The package is `contracts/ens` (`@parity/ens`).

## Why ENS matters here

ENS is the agent's control plane, not a label. On every cycle the agent reads its mandate from its own
ENS name: position limits, allowed pools, `parity.paused` and `parity.revoked`. Trading stops unless the
name proves, through an ENSIP-25 record, that it is the same agent registered in the ERC-8004
IdentityRegistry. If ENS cannot be read, the agent fails closed. So the human who owns the name can
stop the agent from any ENS client with one record change, and nothing has to be redeployed.

The same name lets other agents discover and pay Parity without a directory:

- ENSIP-26 records give the x402 / UCP / MCP / A2A endpoints.
- ENSIP-31 gives the accepted payment asset (USDC on Hedera).
- ENSIP-28 lists the EVM accounts the agent operates, each with a signed consent.
- ENSIP-25 links the name to the ERC-8004 entry, which links back to the name.

ENSv2 Enhanced Access Control (EAC) lets the owner delegate only the `parity.*` records to the agent's
own key. The agent can pause itself, but it can never rewrite its identity or payment records. Fleet
members such as `quote.desk.…` are subnames, each with its own resolver and permissions.

## What is live where (checked 2026-12-04)

| Component | Mainnet | Sepolia | Source |
|---|---|---|---|
| ENSv2 (RootRegistry, ETHRegistry, UserRegistry, PermissionedResolver with EAC) | live, default deployment | live, default deployment | https://docs.ens.domains/learn/deployments |
| Universal Resolver (proxy) | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` | same | same |
| ERC-8004 IdentityRegistry | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | https://github.com/erc-8004/erc-8004-contracts |
| ERC-8004 on Hedera testnet (296) | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | | same |

The full address table is in `contracts/ens/src/constants.ts`. Every address was checked on-chain.

New `.eth` registrations go through ENSv2 on both networks. Names that have not migrated still resolve
through `ENSV1Resolver`. `ens:setup` detects these names and falls back to the v1 NameWrapper or the
v1 registry.

## Setup: mainnet (default)

All values come from env. Put them in the repo-root `.env`; the scripts load it with
`--env-file-if-exists`. Add `--dry-run` (or set `ENS_DRY_RUN=true`) to any write script to print
the transactions without signing. A dry run only needs `ENS_OWNER_ADDRESS`.

```bash
ENS_CHAIN=mainnet                      # or sepolia
ENS_RPC_URL=https://ethereum-rpc.publicnode.com
ENS_SUBNAME=desk.parity-vault.eth      # the agent's name
ENS_OWNER_PRIVATE_KEY=0x...            # parent-name owner (or ENS_OWNER_ADDRESS for --dry-run)
ENS_AGENT_ADDRESS=0x...                # agent's EVM key (ENSIP-1 addr + EAC delegate)
ENS_AGENT_PRIVATE_KEY=0x...            # optional: signs the ENSIP-28 consent for that key
HEDERA_OPERATOR_ID=0.0.x               # Parity's Hedera account (receives x402 payments)
ENS_HEDERA_NETWORK=hedera:mainnet
X402_GATEWAY_URL=https://<public gateway>
ERC8004_CHAIN_ID=1
```

1. **Register the parent name.** `pnpm --filter @parity/ens ens:register`
   ENSv2 charges rent in USDC or DAI, not ETH (8 USDC a year for `parity-vault.eth` on 2026-12-05). The
   script prices `ENS_PARENT_NAME` for `ENS_REGISTER_DAYS` (default 365, minimum 28), buys any USDC
   shortfall with ETH on Uniswap v3, then approves, commits, waits 60 s and registers. You can also
   register in the ENS app at https://app.ens.domains with the owner wallet.

   `scripts/onchain-setup.sh` runs steps 1 to 6 below in order, plus the Uniswap v4 hook deploy on
   Unichain. It needs only ETH on Ethereum mainnet at `ENS_OWNER_ADDRESS`: it bridges the hook oracle's
   gas to Unichain itself. In a rehearsal on mainnet forks at ~2 gwei, the whole run used about 0.011 ETH.
2. **Create the agent subname and its resolver.**
   `pnpm --filter @parity/ens ens:setup`
   If the parent has no subregistry yet, the script:
   - deploys a `UserRegistry` for the parent (mainnet: `UserRegistryFactory`) and attaches it with
     `setSubregistry`;
   - deploys a `PermissionedResolver` proxy for the owner through `VerifiableFactory` (deterministic
     address, salt `keccak256("OwnedResolver", owner, version)`);
   - calls `register("desk", owner, 0x0, resolver, roles, parentExpiry)`.

   It prints the `ENS_RESOLVER_ADDRESS` to keep in `.env`.
3. **Serve the ERC-8004 registration file.** `pnpm --filter @parity/ens ens:agent-json` prints a
   `registration-v1` document that includes an `ENS` service entry. Serve it at
   `${X402_GATEWAY_URL}/agent.json`. The gateway already serves an ERC-8004 registration file there
   (the UCP card with prices is at `/ucp.json`).
4. **Register in ERC-8004.** `pnpm --filter @parity/ens ens:register-erc8004`
   This simulates and then sends `register(agentURI)` and prints `ERC8004_AGENT_ID=<id>`. Put that
   value in `.env`. Use `ERC8004_CHAIN_ID=296` to register on Hedera testnet instead; the ENSIP-25 key
   then encodes chain 296.
5. **Publish the profile and mandate.** Run this as one transaction:
   `pnpm --filter @parity/ens ens:publish`
6. **Delegate the `parity.*` records to the agent key.**
   `pnpm --filter @parity/ens ens:delegate grant`
   Then confirm with `ens:delegate check`.
7. **Optional: spawn a fleet.** Set `ENS_FLEET_JSON='[{"label":"quote","address":"0x…","endpoints":{"x402":"https://…/x402/toxicity-quote"}}]'`,
   then run `pnpm --filter @parity/ens ens:fleet`.
8. **Verify that the name resolves.**
   `pnpm --filter @parity/ens ens:inspect` should print `"source": "mainnet-live"` and
   `"active": true`, with no `reasons`. You can also check the name at
   https://app.ens.domains/desk.parity-vault.eth.

### Gas (mainnet)

Every record write is an L1 transaction, so the scripts batch all setters for a name into one
`resolver.multicall(bytes[])` call. Both the ENSv2 PermissionedResolver and the legacy PublicResolver
support `multicall`.

The estimates below come from `eth_estimateGas` against a live ENSv2 name on 2026-12-04, when gas cost
about 3 gwei:

| Step | Gas | Notes |
|---|---|---|
| Deploy PermissionedResolver proxy | ~183k | once per owner (or once per fleet member) |
| Deploy UserRegistry + `setSubregistry` | depends on the factory | only if the parent has no subregistry yet |
| `register(desk, …)` | ~152k | |
| `ens:publish`, full profile (25 setters) | ~2.32M in one multicall | about 3.11M as 25 separate txs, plus 24 extra base fees and confirmations |
| `ens:delegate grant` (8 keys) | ~524k | |
| `ens:set-mandate pause` | ~75k | the kill-switch |

The largest single cost is `agent-context`, because it is a JSON blob. Keep it short, or set
`PARITY_AGENT_CONTEXT` to a compact string.

## Setup: Sepolia

The steps are the same with `ENS_CHAIN=sepolia`. Use `ENS_RPC_URL`; `SEPOLIA_RPC_URL` is still
honoured. Register the parent at https://sepolia.app.ens.domains. Use `ERC8004_CHAIN_ID=11155111` if
the agent is registered in the Sepolia registry. On Sepolia, both resolver and UserRegistry proxies
are deployed through `VerifiableFactory`.

## Records

| Key | Kind | Spec | Meaning |
|---|---|---|---|
| `agent-registration[<ERC-7930 registry>][<agentId>]` | text | ENSIP-25 | `"1"` means the name owner attests to this ERC-8004 entry. For mainnet: `agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][<id>]`. **Missing or empty means the mandate is inactive.** |
| `agent-context` | text | ENSIP-26 | JSON: name, ERC-8004 ref, endpoints, payment hints, mandate keys, Hedera account, fleet |
| `agent-endpoint[web]`, `agent-endpoint[mcp]`, `agent-endpoint[a2a]` | text | ENSIP-26 | Standard protocols. MCP and A2A are published only if `PARITY_MCP_URL` / `PARITY_A2A_URL` are set |
| `agent-endpoint[x402]`, `agent-endpoint[ucp]` | text | ENSIP-26 extension | x402 API base and `/.well-known/ucp`. These protocol values are **not standardized** (the spec allows new values) |
| `description`, `url`, `avatar` | text | ENSIP-5 | |
| `addr(60)` | address | ENSIP-1/9 | Agent EVM key |
| `addr(0x80000000 \| 295)` | address | ENSIP-11 | Hedera EVM address (long-zero form of `HEDERA_OPERATOR_ID`, or `HEDERA_OPERATOR_EVM_ADDRESS`) |
| `accounts[<chainId>]`, `accounts[<chainId>][<account>]`, `accounts-chains` | data (ENSIP-24) | ENSIP-28 | Accounts the agent operates, each with an EIP-712 consent (`ENS Name Owned Accounts` v1). The ENS-chain account is signed by `ENS_AGENT_PRIVATE_KEY`; the Hedera ECDSA account (chain 295/296) by `HEDERA_EVM_PRIVATE_KEY` |
| `payment-preference` | data (ENSIP-24) | ENSIP-31 | ERC-7930 entries. Default: USDC HTS `0.0.456858` on Hedera mainnet, encoded on chain 295 at `0x000000000000000000000000000000000006f89a` (that is, `hedera:mainnet/token:0.0.456858`) |
| `parity.paused` | text | Parity | `true` is the kill-switch; the agent stops on its next read |
| `parity.revoked` | text | Parity | `true` revokes the mandate |
| `parity.maxLtvBps`, `parity.maxNotionalUsd`, `parity.maxSlippageBps`, `parity.minRebalanceEvUsd`, `parity.allowedPools` | text | Parity | Risk limits |
| `parity.hederaAccount` | text | Parity | Native Hedera id `0.0.x`. ENSIP-28 and ENSIP-9 cannot carry it |
| `parity.fleet`, `parity.role` | text | Parity | Fleet discovery |

## How Parity uses ENS at runtime

`readEnsMandate()` runs inside the agent loop (`apps/agent/src/feeds.ts`):

1. It reads the ENSIP-25 record and the `parity.*` records from the configured chain through the
   Universal Resolver, which supports CCIP-read. In the same call it reads the ENSIP-26/28/31 profile
   and verifies every ENSIP-28 consent.
2. The mandate is `active` only when **all** of these hold:
   - the ENSIP-25 record is non-empty;
   - `parity.paused` and `parity.revoked` are not `true`;
   - if `ENS_REQUIRE_EAC_DELEGATION=true`, the agent key still holds `ROLE_SET_TEXT` on every
     `parity.*` key. Revoking that delegation therefore also stops the agent.
3. **Failure handling:**
   - On an RPC failure, the last good read is reused for up to `ENS_MANDATE_MAX_STALENESS_MS`
     (default 300000), with `source: "cached"`.
   - After that window, the result is an inactive mandate with zero limits and
     `source: "unavailable"`.
   - The old always-active behaviour exists only with `ENS_MANDATE_READ_MODE=fallback`
     (`source: "local-fallback"`), and is for local dev only.
4. `reasons[]` explains every inactive state; the dashboard can show these directly.

Kill-switch from the CLI:

- `ens:set-mandate pause` (owner)
- `ens:set-mandate pause --as-agent` (the agent pausing itself through EAC)
- `ens:set-mandate resume`
- `ens:set-mandate revoke`

## Known gaps

- ENSIP-25, 26, 28 and 31 and ERC-8004 are all **drafts**.
- `agent-endpoint[x402]` and `agent-endpoint[ucp]` are extensions that ENSIP-26 does not define.
- ENSIP-28 is EVM-only, and only secp256k1 keys can sign the consent. A Hedera account with an
  Ed25519 key (like the default `HEDERA_OPERATOR_KEY`) cannot be listed; its id is published in
  `parity.hederaAccount` and as an ENSIP-11 long-zero address instead.
- ERC-7930 has no CAIP-350 profile for the `hedera` namespace, so ENSIP-31 entries use Hedera's EVM
  chain ids. The `hedera:mainnet/token:…` form is derived when the records are read.
- EAC setter roles in the deployed PermissionedResolver are scoped to the record key, not to the name.
  A delegate can write those keys on every name served by **that resolver instance**. This is why
  every agent or fleet name gets its own resolver proxy.
- For a parent name that has not migrated from ENSv1, the fallback path is implemented but has not
  been exercised on-chain end to end.
