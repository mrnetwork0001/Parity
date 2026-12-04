// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {ParityLvrShieldHook} from "../src/ParityLvrShieldHook.sol";
import {ParityHookMiner} from "../script/DeployParityHook.s.sol";

contract ParityLvrShieldHookTest is Deployers {
    using PoolIdLibrary for PoolKey;

    ParityLvrShieldHook hook;
    PoolKey poolKey;
    address oracle = address(0xA11CE);
    uint256 constant MAX_STALE = 100;
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();

        address hookAddress = address(
            uint160(Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG) ^ (0x4444 << 144)
        );

        deployCodeTo(
            "ParityLvrShieldHook.sol:ParityLvrShieldHook",
            abi.encode(manager, address(this), oracle, MAX_STALE),
            hookAddress
        );
        hook = ParityLvrShieldHook(hookAddress);

        poolKey = PoolKey({
            currency0: currency0,
            currency1: currency1,
            fee: LPFeeLibrary.DYNAMIC_FEE_FLAG,
            tickSpacing: 60,
            hooks: IHooks(address(hook))
        });

        manager.initialize(poolKey, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(poolKey, LIQUIDITY_PARAMS, ZERO_BYTES);
    }

    function test_scalesDynamicFeeWithToxicityScore() public {
        vm.prank(oracle);
        hook.setToxicityOracle(10, false);
        assertEq(hook.previewDynamicFee(), 1450);

        vm.expectEmit(true, true, false, true, address(hook));
        emit ParityLvrShieldHook.SwapShielded(poolKey.toId(), address(swapRouter), 10, 1450);

        swapRouter.swap(
            poolKey,
            SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: MIN_PRICE_LIMIT}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );

        vm.prank(oracle);
        hook.setToxicityOracle(90, false);
        assertEq(hook.previewDynamicFee(), 9050);

        vm.expectEmit(true, true, false, true, address(hook));
        emit ParityLvrShieldHook.SwapShielded(poolKey.toId(), address(swapRouter), 90, 9050);

        swapRouter.swap(
            poolKey,
            SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: MIN_PRICE_LIMIT}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );
    }

    function test_revertsSwapWhenMandatePaused() public {
        vm.prank(oracle);
        hook.setToxicityOracle(80, true);

        vm.expectRevert();
        swapRouter.swap(
            poolKey,
            SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: MIN_PRICE_LIMIT}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );
    }

    function test_rejectsUnauthorizedOracleUpdate() public {
        vm.prank(address(0xBAD));
        vm.expectRevert(ParityLvrShieldHook.OnlyAuthorizedOracle.selector);
        hook.setToxicityOracle(50, false);
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    function _swap() internal {
        swapRouter.swap(
            poolKey,
            SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: MIN_PRICE_LIMIT}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );
    }

    // ---------------------------------------------------------------------
    // Fee curve
    // ---------------------------------------------------------------------

    function test_feeCurveEndpoints() public {
        assertEq(hook.feeForScore(0), 500);
        assertEq(hook.feeForScore(100), 10_000);
        assertEq(hook.MAX_FEE(), 10_000);

        vm.prank(oracle);
        hook.setToxicityOracle(0, false);
        assertEq(hook.previewDynamicFee(), 500);
        assertEq(hook.currentFee(), 500);

        vm.expectEmit(true, true, false, true, address(hook));
        emit ParityLvrShieldHook.SwapShielded(poolKey.toId(), address(swapRouter), 0, 500);
        _swap();

        vm.prank(oracle);
        hook.setToxicityOracle(100, false);
        assertEq(hook.previewDynamicFee(), 10_000);
        assertEq(hook.currentFee(), 10_000);

        vm.expectEmit(true, true, false, true, address(hook));
        emit ParityLvrShieldHook.SwapShielded(poolKey.toId(), address(swapRouter), 100, 10_000);
        _swap();
    }

    function testFuzz_feeCurveIsBoundedAndMonotonic(uint8 score) public view {
        score = uint8(bound(score, 0, 99));
        uint24 fee = hook.feeForScore(score);
        assertGe(fee, 500);
        assertLe(fee, 10_000);
        assertLt(fee, hook.feeForScore(score + 1));
    }

    function test_rejectsScoreAbove100() public {
        vm.prank(oracle);
        vm.expectRevert(ParityLvrShieldHook.InvalidToxicityScore.selector);
        hook.setToxicityOracle(101, false);

        vm.expectRevert(ParityLvrShieldHook.InvalidToxicityScore.selector);
        hook.feeForScore(101);
    }

    // ---------------------------------------------------------------------
    // Staleness fail-safe
    // ---------------------------------------------------------------------

    function test_staleOracleChargesMaxFee() public {
        vm.prank(oracle);
        hook.setToxicityOracle(10, false);
        // Read from the hook, not `block.number`: under via_ir the optimizer may re-read block.number after vm.roll.
        uint256 updatedAt = hook.lastUpdatedBlock();

        // Exactly at the window edge the score is still trusted.
        vm.roll(updatedAt + MAX_STALE);
        assertFalse(hook.isStale());
        assertEq(hook.currentFee(), 1450);

        // One block past the window: fail-safe kicks in.
        vm.roll(updatedAt + MAX_STALE + 1);
        assertTrue(hook.isStale());
        assertEq(hook.currentFee(), 10_000);
        // previewDynamicFee keeps reporting the raw oracle curve.
        assertEq(hook.previewDynamicFee(), 1450);

        vm.expectEmit(true, false, false, true, address(hook));
        emit ParityLvrShieldHook.StaleOracleFailSafe(poolKey.toId(), updatedAt, updatedAt + MAX_STALE + 1, 10_000);
        vm.expectEmit(true, true, false, true, address(hook));
        emit ParityLvrShieldHook.SwapShielded(poolKey.toId(), address(swapRouter), 10, 10_000);
        _swap();

        // A fresh oracle write restores the curve.
        vm.prank(oracle);
        hook.setToxicityOracle(10, false);
        assertFalse(hook.isStale());
        assertEq(hook.currentFee(), 1450);
    }

    function test_ownerCanTuneStalenessWindow() public {
        vm.roll(block.number + MAX_STALE + 1);
        assertTrue(hook.isStale());

        hook.setMaxStalenessBlocks(MAX_STALE * 10);
        assertEq(hook.maxStalenessBlocks(), MAX_STALE * 10);
        assertFalse(hook.isStale());

        vm.expectRevert(ParityLvrShieldHook.InvalidStalenessWindow.selector);
        hook.setMaxStalenessBlocks(0);

        vm.prank(oracle);
        vm.expectRevert(ParityLvrShieldHook.OnlyOwner.selector);
        hook.setMaxStalenessBlocks(1);
    }

    function test_constructorRejectsZeroStalenessWindow() public {
        vm.expectRevert(ParityLvrShieldHook.InvalidStalenessWindow.selector);
        new ParityLvrShieldHook(manager, address(this), oracle, 0);
    }

    // ---------------------------------------------------------------------
    // Pause
    // ---------------------------------------------------------------------

    function test_pauseRevertsEvenWhenStaleAndUnpauseRestoresSwaps() public {
        vm.prank(oracle);
        hook.setToxicityOracle(0, true);
        vm.roll(block.number + MAX_STALE + 1);

        vm.expectRevert();
        _swap();

        vm.prank(oracle);
        hook.setToxicityOracle(0, false);
        vm.expectEmit(true, true, false, true, address(hook));
        emit ParityLvrShieldHook.SwapShielded(poolKey.toId(), address(swapRouter), 0, 500);
        _swap();
    }

    // ---------------------------------------------------------------------
    // Access control
    // ---------------------------------------------------------------------

    function test_ownerMayAlsoPublishScore() public {
        hook.setToxicityOracle(42, false);
        assertEq(hook.toxicityScore(), 42);
    }

    function test_setGuardianOracleIsOwnerOnly() public {
        vm.prank(oracle);
        vm.expectRevert(ParityLvrShieldHook.OnlyOwner.selector);
        hook.setGuardianOracle(address(0xBAD));

        address next = address(0xB0B);
        hook.setGuardianOracle(next);
        assertEq(hook.guardianOracle(), next);

        vm.prank(oracle);
        vm.expectRevert(ParityLvrShieldHook.OnlyAuthorizedOracle.selector);
        hook.setToxicityOracle(1, false);
    }

    function test_transferOwnership() public {
        address newOwner = address(0xC0FFEE);

        vm.prank(address(0xBAD));
        vm.expectRevert(ParityLvrShieldHook.OnlyOwner.selector);
        hook.transferOwnership(newOwner);

        vm.expectRevert(ParityLvrShieldHook.ZeroAddress.selector);
        hook.transferOwnership(address(0));

        vm.expectEmit(true, true, false, false, address(hook));
        emit ParityLvrShieldHook.OwnershipTransferred(address(this), newOwner);
        hook.transferOwnership(newOwner);
        assertEq(hook.owner(), newOwner);

        // Old owner lost its powers.
        vm.expectRevert(ParityLvrShieldHook.OnlyOwner.selector);
        hook.setGuardianOracle(address(this));

        vm.prank(newOwner);
        hook.setGuardianOracle(address(0xD00D));
        assertEq(hook.guardianOracle(), address(0xD00D));
    }

    // ---------------------------------------------------------------------
    // Address mining (same miner the deploy script uses)
    // ---------------------------------------------------------------------

    function test_minedSaltDeploysHookWithExactFlags() public {
        if (CREATE2_DEPLOYER.code.length == 0) {
            vm.etch(
                CREATE2_DEPLOYER,
                hex"7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3"
            );
        }
        uint160 flags = uint160(Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG);
        bytes memory initCode = abi.encodePacked(
            type(ParityLvrShieldHook).creationCode, abi.encode(manager, address(this), oracle, MAX_STALE)
        );
        (address expected, bytes32 salt) = ParityHookMiner.find(CREATE2_DEPLOYER, flags, initCode, 0, 500_000);
        assertEq(uint160(expected) & Hooks.ALL_HOOK_MASK, flags);

        (bool ok, bytes memory ret) = CREATE2_DEPLOYER.call(abi.encodePacked(salt, initCode));
        assertTrue(ok);
        // forge-lint: disable-next-line(unsafe-typecast)
        assertEq(address(bytes20(ret)), expected);

        ParityLvrShieldHook mined = ParityLvrShieldHook(expected);
        assertEq(mined.maxStalenessBlocks(), MAX_STALE);

        // And it can actually back a dynamic-fee pool.
        PoolKey memory key = PoolKey({
            currency0: currency0,
            currency1: currency1,
            fee: LPFeeLibrary.DYNAMIC_FEE_FLAG,
            tickSpacing: 10,
            hooks: IHooks(expected)
        });
        manager.initialize(key, SQRT_PRICE_1_1);
    }

    function test_rejectsStaticFeePool() public {
        PoolKey memory key = PoolKey({
            currency0: currency0,
            currency1: currency1,
            fee: 3000,
            tickSpacing: 10,
            hooks: IHooks(address(hook))
        });
        vm.expectRevert();
        manager.initialize(key, SQRT_PRICE_1_1);
    }
}
