// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {ParityLvrShieldHook} from "../src/ParityLvrShieldHook.sol";
import {ParityV4Addresses} from "./DeployParityHook.s.sol";

/// @title SeedParityPool
/// @notice Makes the hook demonstrable on a testnet: deploys two mock ERC20s (pHBAR / pUSDC), initializes a
///         dynamic-fee pool (LPFeeLibrary.DYNAMIC_FEE_FLAG) wired to ParityLvrShieldHook, seeds liquidity with
///         v4-core's PoolModifyLiquidityTest router, optionally pushes a demo toxicity score, then runs one demo swap
///         through PoolSwapTest so a `SwapShielded` event with the dynamic fee lands on-chain.
///
/// WARNING: the two tokens are MOCK ERC20s minted out of thin air. On mainnet this creates a real pool with
///          worthless tokens: useful only as a verifiable demo of the hook, never as real liquidity. Gas is real.
///
/// Env:
///   HOOK_ADDRESS             deployed ParityLvrShieldHook (required)
///   POOL_MANAGER             optional override; defaults to the official PoolManager for block.chainid
///   CONFIRM_MAINNET          must be "true" on chain 1 or 130
///   MODIFY_LIQUIDITY_ROUTER  optional existing PoolModifyLiquidityTest (deploys a fresh one if unset)
///   SWAP_ROUTER              optional existing PoolSwapTest (deploys a fresh one if unset)
///   DEMO_TOXICITY_SCORE      optional 0-100; if set, broadcaster (must be hook owner or oracle) writes it first
///
/// Usage (Unichain mainnet):
///   CONFIRM_MAINNET=true HOOK_ADDRESS=0x... forge script script/SeedParityPool.s.sol:SeedParityPool \
///     --rpc-url https://mainnet.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast
contract SeedParityPool is Script {
    using PoolIdLibrary for PoolKey;

    uint160 internal constant SQRT_PRICE_1_1 = 79228162514264337593543950336;
    int24 internal constant TICK_SPACING = 60;
    uint256 internal constant MINT_AMOUNT = 1_000_000 ether;
    uint256 internal constant NO_DEMO_SCORE = type(uint256).max;

    function run() external returns (PoolKey memory key) {
        ParityV4Addresses.requireMainnetConfirmation(vm.envOr("CONFIRM_MAINNET", false));
        IPoolManager manager =
            IPoolManager(vm.envOr("POOL_MANAGER", ParityV4Addresses.poolManager(block.chainid)));
        require(address(manager) != address(0), "No official PoolManager for this chain: set POOL_MANAGER");
        ParityLvrShieldHook hook = ParityLvrShieldHook(vm.envAddress("HOOK_ADDRESS"));
        address lpRouterAddr = vm.envOr("MODIFY_LIQUIDITY_ROUTER", address(0));
        address swapRouterAddr = vm.envOr("SWAP_ROUTER", address(0));
        uint256 demoScore = vm.envOr("DEMO_TOXICITY_SCORE", NO_DEMO_SCORE);

        require(address(hook.poolManager()) == address(manager), "hook was deployed for a different PoolManager");

        vm.startBroadcast();
        address me = msg.sender;

        // 1. Two mock tokens standing in for HBAR / USDC on the EVM testnet.
        MockERC20 tokenA = new MockERC20("Parity Mock HBAR", "pHBAR", 18);
        MockERC20 tokenB = new MockERC20("Parity Mock USDC", "pUSDC", 18);
        tokenA.mint(me, MINT_AMOUNT);
        tokenB.mint(me, MINT_AMOUNT);
        (Currency currency0, Currency currency1) = address(tokenA) < address(tokenB)
            ? (Currency.wrap(address(tokenA)), Currency.wrap(address(tokenB)))
            : (Currency.wrap(address(tokenB)), Currency.wrap(address(tokenA)));

        // 2. Test routers (v4-core). Reuse the officially deployed ones if provided.
        PoolModifyLiquidityTest lpRouter = lpRouterAddr == address(0)
            ? new PoolModifyLiquidityTest(manager)
            : PoolModifyLiquidityTest(lpRouterAddr);
        PoolSwapTest swapRouter =
            swapRouterAddr == address(0) ? new PoolSwapTest(manager) : PoolSwapTest(swapRouterAddr);

        tokenA.approve(address(lpRouter), type(uint256).max);
        tokenB.approve(address(lpRouter), type(uint256).max);
        tokenA.approve(address(swapRouter), type(uint256).max);
        tokenB.approve(address(swapRouter), type(uint256).max);

        // 3. Dynamic-fee pool wired to the hook. beforeInitialize rejects static-fee pools.
        key = PoolKey({
            currency0: currency0,
            currency1: currency1,
            fee: LPFeeLibrary.DYNAMIC_FEE_FLAG,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        manager.initialize(key, SQRT_PRICE_1_1);

        // 4. Seed liquidity +/- 600 ticks around price 1.
        lpRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({tickLower: -600, tickUpper: 600, liquidityDelta: 100 ether, salt: bytes32(0)}),
            ""
        );

        // 5. Optional: push a demo score so the swap below pays a non-base fee.
        if (demoScore != NO_DEMO_SCORE) {
            require(demoScore <= 100, "DEMO_TOXICITY_SCORE must be 0-100");
            hook.setToxicityOracle(uint8(demoScore), false);
        }

        // 6. Demo swap: exact-input 0.1 token0 -> token1. Emits SwapShielded(poolId, swapRouter, score, fee).
        BalanceDelta delta = swapRouter.swap(
            key,
            SwapParams({zeroForOne: true, amountSpecified: -0.1 ether, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopBroadcast();

        console2.log("broadcaster:", me);
        console2.log("currency0:", Currency.unwrap(currency0));
        console2.log("currency1:", Currency.unwrap(currency1));
        console2.log("PoolModifyLiquidityTest:", address(lpRouter));
        console2.log("PoolSwapTest:", address(swapRouter));
        console2.log("hook:", address(hook));
        console2.log("poolId:");
        console2.logBytes32(PoolId.unwrap(key.toId()));
        console2.log("hook.currentFee():", uint256(hook.currentFee()));
        console2.log("demo swap amount0 delta:", int256(delta.amount0()));
        console2.log("demo swap amount1 delta:", int256(delta.amount1()));
    }
}
