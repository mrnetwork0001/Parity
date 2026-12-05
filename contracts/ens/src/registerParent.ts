import { encodeFunctionData, erc20Abi, getAddress, parseAbi, toHex, zeroAddress, type Address, type Hex } from "viem";
import { normalize } from "viem/ens";
import { createScriptContext, log, runScript } from "./cli.js";

/**
 * Registers the parent .eth name (e.g. parity-vault.eth) through the ENSv2 ETHRegistrar, so that a fresh
 * owner key needs nothing but ETH:
 *   1. price the name in USDC for ENS_REGISTER_DAYS (default 365; the registrar minimum is 28)
 *   2. if the owner holds too little USDC, buy exactly that much with ETH on Uniswap v3 (WETH/USDC 0.05%)
 *   3. approve the registrar, commit, wait out MIN_COMMITMENT_AGE, register
 * ENSv2 charges rent in an ERC-20 (USDC or DAI), never in ETH. The name is registered with no subregistry
 * and no resolver: ens:setup attaches both. Mainnet only (ENS_CHAIN=mainnet). Supports --dry-run.
 */

const ETH_REGISTRAR_ABI = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function MIN_REGISTER_DURATION() view returns (uint64)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function commitmentAt(bytes32 commitment) view returns (uint64)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)",
]);

const QUOTER_V2_ABI = parseAbi([
  "function quoteExactOutputSingle((address tokenIn, address tokenOut, uint256 amount, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountIn, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

const SWAP_ROUTER_02_ABI = parseAbi([
  "function exactOutputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountOut, uint256 amountInMaximum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountIn)",
  "function refundETH() payable",
  "function multicall(uint256 deadline, bytes[] data) payable returns (bytes[] results)",
]);

/** Ethereum mainnet addresses: Circle USDC, WETH9, Uniswap v3 QuoterV2 and SwapRouter02 (docs.uniswap.org deployments). */
const MAINNET = {
  usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as Address,
  weth: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" as Address,
  quoterV2: "0x61fFE014bA17989E743c5F6cB21bF9697530B21e" as Address,
  swapRouter02: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45" as Address,
  usdcWethFee: 500,
};

const ZERO_BYTES32 = `0x${"0".repeat(64)}` as Hex;

runScript(async () => {
  const ctx = createScriptContext();
  if (ctx.chain.name !== "mainnet") throw new Error("ens:register is wired for Ethereum mainnet (ENS_CHAIN=mainnet).");
  const parent = normalize(process.env.ENS_PARENT_NAME ?? "parity-vault.eth");
  if (!parent.endsWith(".eth") || parent.split(".").length !== 2) throw new Error(`ENS_PARENT_NAME must be a second-level .eth name, got ${parent}`);
  const label = parent.slice(0, -4);
  const registrar = ctx.chain.v2.ethRegistrar;
  const owner = ctx.sender;
  const read = ctx.client.readContract.bind(ctx.client);

  const minDuration = await read({ address: registrar, abi: ETH_REGISTRAR_ABI, functionName: "MIN_REGISTER_DURATION" });
  const days = Number(process.env.ENS_REGISTER_DAYS ?? 365);
  const duration = BigInt(Math.round(days * 86_400));
  if (duration < minDuration) throw new Error(`ENS_REGISTER_DAYS=${days} is below the registrar minimum of ${Number(minDuration) / 86_400} days`);

  if (!(await read({ address: registrar, abi: ETH_REGISTRAR_ABI, functionName: "isAvailable", args: [label] }))) {
    const universal = await ctx.client.getEnsAddress({ name: parent, universalResolverAddress: ctx.chain.v2.universalResolver }).catch(() => null);
    log(`${parent} is not available (already registered${universal ? `, resolves to ${universal}` : ""}). Nothing to do.`);
    return;
  }

  const [base, premium] = await read({ address: registrar, abi: ETH_REGISTRAR_ABI, functionName: "getRegisterPrice", args: [label, duration, MAINNET.usdc] });
  const price = base + premium;
  log(`${parent}: ${days} days for ${Number(price) / 1e6} USDC (owner ${owner}, dryRun=${ctx.dryRun})`);

  const usdcBalance = await read({ address: MAINNET.usdc, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
  const ethBalance = await ctx.client.getBalance({ address: owner });
  log(`balances: ${Number(ethBalance) / 1e18} ETH, ${Number(usdcBalance) / 1e6} USDC`);

  const send = async (to: Address, data: Hex, description: string, value = 0n): Promise<bigint | null> => {
    if (ctx.dryRun || !ctx.wallet || !ctx.account) {
      log(`[dry-run] ${description}${value ? ` (value ${Number(value) / 1e18} ETH)` : ""}`);
      return null;
    }
    const gas = await ctx.client.estimateGas({ account: ctx.account.address, to, data, value });
    const hash = await ctx.wallet.sendTransaction({ account: ctx.account, chain: ctx.wallet.chain, to, data, value, gas: (gas * 12n) / 10n });
    log(`${description} tx=${hash}`);
    const receipt = await ctx.client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${description} reverted (tx ${hash})`);
    return receipt.blockNumber;
  };

  // 1. Buy the USDC shortfall with ETH (exact output, 2% slippage cap, unused ETH refunded).
  if (usdcBalance < price) {
    const need = price - usdcBalance;
    const { result } = await ctx.client.simulateContract({
      address: MAINNET.quoterV2,
      abi: QUOTER_V2_ABI,
      functionName: "quoteExactOutputSingle",
      args: [{ tokenIn: MAINNET.weth, tokenOut: MAINNET.usdc, amount: need, fee: MAINNET.usdcWethFee, sqrtPriceLimitX96: 0n }],
    });
    const maxIn = (result[0] * 102n) / 100n;
    if (!ctx.dryRun && ethBalance < maxIn) throw new Error(`need about ${Number(maxIn) / 1e18} ETH for the USDC swap, have ${Number(ethBalance) / 1e18}`);
    const swap = encodeFunctionData({
      abi: SWAP_ROUTER_02_ABI,
      functionName: "exactOutputSingle",
      args: [{ tokenIn: MAINNET.weth, tokenOut: MAINNET.usdc, fee: MAINNET.usdcWethFee, recipient: owner, amountOut: need, amountInMaximum: maxIn, sqrtPriceLimitX96: 0n }],
    });
    const refund = encodeFunctionData({ abi: SWAP_ROUTER_02_ABI, functionName: "refundETH" });
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
    const data = encodeFunctionData({ abi: SWAP_ROUTER_02_ABI, functionName: "multicall", args: [deadline, [swap, refund]] });
    await send(MAINNET.swapRouter02, data, `Uniswap v3: buy ${Number(need) / 1e6} USDC for at most ${Number(maxIn) / 1e18} ETH`, maxIn);
  }

  // 2. Allow the registrar to take the rent.
  const allowance = await read({ address: MAINNET.usdc, abi: erc20Abi, functionName: "allowance", args: [owner, registrar] });
  if (allowance < price) {
    await send(MAINNET.usdc, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [registrar, price] }), `USDC.approve(ETHRegistrar, ${Number(price) / 1e6})`);
  }

  // 3. Commit, wait, register. The secret only has to survive this process.
  const secret = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const commitment = await read({
    address: registrar,
    abi: ETH_REGISTRAR_ABI,
    functionName: "makeCommitment",
    args: [label, owner, secret, zeroAddress, zeroAddress, duration, ZERO_BYTES32],
  });
  const commitBlock = await send(registrar, encodeFunctionData({ abi: ETH_REGISTRAR_ABI, functionName: "commit", args: [commitment] }), `ETHRegistrar.commit(${parent})`);

  const minAge = await read({ address: registrar, abi: ETH_REGISTRAR_ABI, functionName: "MIN_COMMITMENT_AGE" });
  if (!ctx.dryRun) {
    // Take the commit time from the commit's own block: a load-balanced public RPC can answer a read of
    // commitmentAt from a node that has not seen the commit yet (0), which would skip the wait entirely.
    const committedAt = (await ctx.client.getBlock({ blockNumber: commitBlock! })).timestamp;
    const readyAt = committedAt + minAge + 24n; // two blocks of margin for the node that runs register
    log(`waiting until ${readyAt - committedAt}s after the commit for it to mature...`);
    for (;;) {
      const block = await ctx.client.getBlock();
      if (block.timestamp > readyAt) break;
      await new Promise((r) => setTimeout(r, 5_000));
    }
    const onChain = await read({ address: registrar, abi: ETH_REGISTRAR_ABI, functionName: "commitmentAt", args: [commitment] });
    if (onChain === 0n) throw new Error("commitment not visible on the RPC node: re-run in a minute (a new commit is made)");
  } else {
    log(`[dry-run] wait ${minAge}s (MIN_COMMITMENT_AGE)`);
  }

  await send(
    registrar,
    encodeFunctionData({
      abi: ETH_REGISTRAR_ABI,
      functionName: "register",
      args: [label, owner, secret, zeroAddress, zeroAddress, duration, MAINNET.usdc, ZERO_BYTES32],
    }),
    `ETHRegistrar.register(${parent}, owner=${getAddress(owner)}, ${days} days)`
  );
  log(`${parent} registered to ${owner}. Next: pnpm --filter @parity/ens ens:setup`);
});
