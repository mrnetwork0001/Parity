#!/usr/bin/env bash
# One-shot on-chain setup for the ENS identity (Ethereum mainnet) and the Uniswap v4 hook (Unichain).
# Needs ETH on Ethereum mainnet at ENS_OWNER_ADDRESS, and nothing else: the ENS rent is bought in USDC on
# Uniswap, and gas for the hook oracle is bridged to Unichain through the official OP Stack bridge.
#
# Every step is skipped when it is already done, so the script can be re-run after a failure.
# New addresses (ENS_RESOLVER_ADDRESS, ERC8004_AGENT_ID, UNISWAP_V4_HOOK_ADDRESS) are written back to ENV_FILE.
#
# Usage:  scripts/onchain-setup.sh                      # uses ./.env and the RPCs in it
#         ENV_FILE=/tmp/fork.env ENS_RPC_URL=http://127.0.0.1:8557 HOOK_RPC_URL=http://127.0.0.1:8546 scripts/onchain-setup.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/.env}"
# Values given on the command line win over the env file.
OVERRIDE_ENS_RPC="${ENS_RPC_URL:-}"
OVERRIDE_HOOK_RPC="${HOOK_RPC_URL:-}"
# .env is dotenv syntax, not shell (values may hold unquoted spaces), so parse it instead of sourcing it.
eval "$(python3 - "$ENV_FILE" <<'PY'
import re, shlex, sys
for line in open(sys.argv[1]):
    m = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$", line.rstrip("\n"))
    if not m:
        continue
    key, value = m.group(1), m.group(2).strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        value = value[1:-1]
    print(f"export {key}={shlex.quote(value)}")
PY
)"
ENS_RPC_URL="${OVERRIDE_ENS_RPC:-${ENS_RPC_URL:-https://ethereum-rpc.publicnode.com}}"
HOOK_RPC_URL="${OVERRIDE_HOOK_RPC:-${HOOK_RPC_URL:-https://mainnet.unichain.org}}"
export ENS_RPC_URL HOOK_RPC_URL

# Official Unichain L1StandardBridge proxy on Ethereum (checked on-chain: otherBridge 0x42..10, l2ChainId 130).
UNICHAIN_L1_BRIDGE=0x81014F44b0a345033bB2b3B21C7a1A308B35fEeA
ORACLE_TOP_UP_ETH="${ORACLE_TOP_UP_ETH:-0.001}"
ORACLE_MIN_WEI="${ORACLE_MIN_WEI:-200000000000000}" # 0.0002 ETH: months of heartbeats at Unichain gas prices
MIN_OWNER_ETH="${MIN_OWNER_ETH:-0.012}"

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
need() { [ -n "${!1:-}" ] || { echo "Set $1 in $ENV_FILE" >&2; exit 1; }; }
setenv() { # setenv KEY VALUE: update or append KEY in ENV_FILE, and in this shell
  python3 - "$ENV_FILE" "$1" "$2" <<'PY'
import re, sys
path, key, value = sys.argv[1:]
text = open(path).read()
if re.search(rf"^{re.escape(key)}=.*$", text, re.M):
    text = re.sub(rf"^{re.escape(key)}=.*$", lambda _: f"{key}={value}", text, flags=re.M)
else:
    text = text.rstrip("\n") + f"\n{key}={value}\n"
open(path, "w").write(text)
PY
  export "$1=$2"
}
ens() { (cd "$ROOT/contracts/ens" && npx tsx "src/$1.ts" "${@:2}"); }

for k in ENS_OWNER_PRIVATE_KEY ENS_OWNER_ADDRESS ENS_AGENT_ADDRESS DEPLOYER_PRIVATE_KEY HOOK_OWNER HOOK_ORACLE HEDERA_OPERATOR_ID X402_GATEWAY_URL; do need "$k"; done
case "$X402_GATEWAY_URL" in *localhost*|*127.0.0.1*) echo "X402_GATEWAY_URL must be the public URL: it is written into ENS and ERC-8004" >&2; exit 1;; esac
[ "$(cast wallet address "$ENS_OWNER_PRIVATE_KEY")" = "$ENS_OWNER_ADDRESS" ] || { echo "ENS_OWNER_ADDRESS does not match ENS_OWNER_PRIVATE_KEY" >&2; exit 1; }
[ "$(cast wallet address "$DEPLOYER_PRIVATE_KEY")" = "$HOOK_ORACLE" ] || { echo "HOOK_ORACLE must be the DEPLOYER_PRIVATE_KEY address (it pays for the deploy and the heartbeats)" >&2; exit 1; }

say "Balances"
OWNER_WEI=$(cast balance "$ENS_OWNER_ADDRESS" --rpc-url "$ENS_RPC_URL")
ORACLE_WEI=$(cast balance "$HOOK_ORACLE" --rpc-url "$HOOK_RPC_URL")
echo "owner  $ENS_OWNER_ADDRESS on Ethereum: $(cast from-wei "$OWNER_WEI") ETH"
echo "oracle $HOOK_ORACLE on Unichain: $(cast from-wei "$ORACLE_WEI") ETH"

say "1/7 Gas for the hook oracle on Unichain"
if [ "$ORACLE_WEI" -ge "$ORACLE_MIN_WEI" ]; then
  echo "oracle already funded"
else
  [ "$OWNER_WEI" -ge "$(cast to-wei "$MIN_OWNER_ETH")" ] || { echo "Owner needs at least $MIN_OWNER_ETH ETH on Ethereum mainnet" >&2; exit 1; }
  # Explicit gas limit: the portal burns L1 gas for the L2 deposit by a block-dependent amount, so a tight
  # estimate can run out of gas. Only the gas actually used is paid.
  receipt=$(cast send "$UNICHAIN_L1_BRIDGE" "depositETHTo(address,uint32,bytes)" "$HOOK_ORACLE" 200000 0x \
    --value "${ORACLE_TOP_UP_ETH}ether" --gas-limit 1200000 --private-key "$ENS_OWNER_PRIVATE_KEY" --rpc-url "$ENS_RPC_URL")
  printf '%s\n' "$receipt" | grep -E "^(status|transactionHash|gasUsed)"
  printf '%s\n' "$receipt" | grep -qE "^status +1" || { echo "bridge deposit failed" >&2; exit 1; }
  echo "bridged $ORACLE_TOP_UP_ETH ETH to $HOOK_ORACLE on Unichain (arrives in a few minutes)"
fi

say "2/7 Register the parent name"
ens registerParent

say "3/7 Agent subname and resolver"
if [ -z "${ENS_RESOLVER_ADDRESS:-}" ]; then
  out=$(ens setupSubname | tee /dev/stderr)
  setenv ENS_RESOLVER_ADDRESS "$(printf '%s\n' "$out" | sed -n 's/^ENS_RESOLVER_ADDRESS=//p' | tail -1)"
else
  echo "ENS_RESOLVER_ADDRESS=$ENS_RESOLVER_ADDRESS (set)"
fi

say "4/7 ERC-8004 identity"
if [ -z "${ERC8004_AGENT_ID:-}" ]; then
  out=$(ens registerErc8004 | tee /dev/stderr)
  setenv ERC8004_AGENT_ID "$(printf '%s\n' "$out" | sed -n 's/^ERC8004_AGENT_ID=//p' | tail -1)"
else
  echo "ERC8004_AGENT_ID=$ERC8004_AGENT_ID (set)"
fi

say "5/7 Profile, endpoints and mandate on ENS"
ens publishProfile 2>&1 | grep -vE '^\[parity-ens\]   (text|data|addr) '
ens delegateEac grant | tail -3

say "6/7 Uniswap v4 hook on Unichain"
if [ -z "${UNISWAP_V4_HOOK_ADDRESS:-}" ]; then
  for _ in $(seq 1 60); do
    [ "$(cast balance "$HOOK_ORACLE" --rpc-url "$HOOK_RPC_URL")" -ge "$ORACLE_MIN_WEI" ] && break
    echo "waiting for the bridged ETH on Unichain..."; sleep 10
  done
  out=$(cd "$ROOT/contracts/uniswap-v4" && CONFIRM_MAINNET=true forge script script/DeployParityHook.s.sol:DeployParityHook \
    --rpc-url "$HOOK_RPC_URL" --private-key "$DEPLOYER_PRIVATE_KEY" --broadcast 2>&1 | tee /dev/stderr)
  hook=$(printf '%s\n' "$out" | sed -n 's/.*ParityLvrShieldHook deployed at: *//p' | tail -1)
  [ -n "$hook" ] || { echo "hook deploy failed" >&2; exit 1; }
  setenv UNISWAP_V4_HOOK_ADDRESS "$hook"
  (cd "$ROOT/contracts/uniswap-v4" && HOOK_ADDRESS="$hook" DEMO_TOXICITY_SCORE="${DEMO_TOXICITY_SCORE:-50}" CONFIRM_MAINNET=true \
    forge script script/SeedParityPool.s.sol:SeedParityPool --rpc-url "$HOOK_RPC_URL" --private-key "$DEPLOYER_PRIVATE_KEY" --broadcast 2>&1 \
    | grep -E "currency0|currency1|PoolSwapTest|poolId|0x[0-9a-f]{64}$|currentFee|ONCHAIN|rror")
else
  echo "UNISWAP_V4_HOOK_ADDRESS=$UNISWAP_V4_HOOK_ADDRESS (set)"
fi

say "7/7 Verify"
ens inspectMandate 2>/dev/null | python3 -c '
import json, sys
t = sys.stdin.read(); d = json.loads(t[t.index("{"):])
print("source:", d.get("source"), "| reasons:", d.get("reasons") or "none")'
echo "hook fee now: $(cast call "$UNISWAP_V4_HOOK_ADDRESS" 'currentFee()(uint24)' --rpc-url "$HOOK_RPC_URL") (hundredths of a bip)"
echo "Done. Set ENS_MANDATE_READ_MODE=live where the agent runs and restart it."
