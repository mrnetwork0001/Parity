// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @title ParityLvrShieldHook
/// @notice Uniswap v4 dynamic-fee hook controlled by Parity's off-chain LVR toxicity oracle and ENSv2 mandate status.
/// @dev Fee curve (hundredths of a bip): fee = BASE_FEE + score * MAX_TOXICITY_SLOPE, i.e. 500 (5 bps) at score 0 and
///      10_000 (100 bps) at score 100. If the oracle has not written for more than `maxStalenessBlocks` blocks, the
///      hook stops trusting the stored score and charges MAX_FEE (fail-safe towards protecting LPs).
///      When `paused` is set (mandate breach), every swap reverts.
contract ParityLvrShieldHook is IHooks {
    using PoolIdLibrary for PoolKey;
    using LPFeeLibrary for uint24;

    error NotPoolManager();
    error OnlyAuthorizedOracle();
    error OnlyOwner();
    error ZeroAddress();
    error InvalidStalenessWindow();
    error MustUseDynamicFee();
    error InvalidToxicityScore();
    error MandatePaused();
    error HookNotImplemented();

    event ToxicityUpdated(uint8 indexed score, bool paused, uint256 blockNumber);
    event SwapShielded(PoolId indexed poolId, address indexed sender, uint8 toxicityScore, uint24 dynamicFee);
    event StaleOracleFailSafe(PoolId indexed poolId, uint256 lastUpdatedBlock, uint256 currentBlock, uint24 fee);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event GuardianOracleUpdated(address indexed previousOracle, address indexed newOracle);
    event MaxStalenessBlocksUpdated(uint256 previousValue, uint256 newValue);

    IPoolManager public immutable poolManager;
    address public owner;
    address public guardianOracle;

    uint8 public toxicityScore;
    bool public paused;
    uint256 public lastUpdatedBlock;
    /// @notice Max number of blocks the oracle may stay silent before swaps are charged MAX_FEE.
    uint256 public maxStalenessBlocks;

    /// @dev Fee bounds in hundredths of a bip (500 = 5 bps, 10_000 = 100 bps)
    uint24 public constant BASE_FEE = 500;
    uint24 public constant MAX_TOXICITY_SLOPE = 95;
    uint24 public constant MAX_FEE = BASE_FEE + 100 * MAX_TOXICITY_SLOPE; // 10_000

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    modifier onlyOracle() {
        if (msg.sender != guardianOracle && msg.sender != owner) revert OnlyAuthorizedOracle();
        _;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    constructor(IPoolManager _poolManager, address _owner, address _guardianOracle, uint256 _maxStalenessBlocks) {
        if (_owner == address(0)) revert ZeroAddress();
        if (_maxStalenessBlocks == 0) revert InvalidStalenessWindow();
        poolManager = _poolManager;
        owner = _owner;
        guardianOracle = _guardianOracle;
        maxStalenessBlocks = _maxStalenessBlocks;
        lastUpdatedBlock = block.number;
        Hooks.validateHookPermissions(
            IHooks(address(this)),
            Hooks.Permissions({
                beforeInitialize: true,
                afterInitialize: false,
                beforeAddLiquidity: false,
                afterAddLiquidity: false,
                beforeRemoveLiquidity: false,
                afterRemoveLiquidity: false,
                beforeSwap: true,
                afterSwap: false,
                beforeDonate: false,
                afterDonate: false,
                beforeSwapReturnDelta: false,
                afterSwapReturnDelta: false,
                afterAddLiquidityReturnDelta: false,
                afterRemoveLiquidityReturnDelta: false
            })
        );
        emit OwnershipTransferred(address(0), _owner);
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function setGuardianOracle(address nextOracle) external onlyOwner {
        emit GuardianOracleUpdated(guardianOracle, nextOracle);
        guardianOracle = nextOracle;
    }

    function setMaxStalenessBlocks(uint256 nextMaxStalenessBlocks) external onlyOwner {
        if (nextMaxStalenessBlocks == 0) revert InvalidStalenessWindow();
        emit MaxStalenessBlocksUpdated(maxStalenessBlocks, nextMaxStalenessBlocks);
        maxStalenessBlocks = nextMaxStalenessBlocks;
    }

    // ---------------------------------------------------------------------
    // Oracle
    // ---------------------------------------------------------------------

    /// @notice Updates the on-chain LVR toxicity score (0-100) and ENSv2 mandate pause state.
    function setToxicityOracle(uint8 newScore, bool pauseExecution) external onlyOracle {
        if (newScore > 100) revert InvalidToxicityScore();
        toxicityScore = newScore;
        paused = pauseExecution;
        lastUpdatedBlock = block.number;
        emit ToxicityUpdated(newScore, pauseExecution, block.number);
    }

    // ---------------------------------------------------------------------
    // Fee views
    // ---------------------------------------------------------------------

    /// @notice Pure fee curve, mirrors @parity/quant-kernel (5 bps calm -> 100 bps toxic).
    function feeForScore(uint8 score) public pure returns (uint24) {
        if (score > 100) revert InvalidToxicityScore();
        return BASE_FEE + uint24(score) * MAX_TOXICITY_SLOPE;
    }

    /// @notice Fee implied by the stored score ONLY, ignoring staleness. Kept for backwards compatibility and for
    ///         dashboards that want to show "what the oracle says". Use `currentFee()` for what a swap pays now.
    function previewDynamicFee() public view returns (uint24) {
        return feeForScore(toxicityScore);
    }

    /// @notice True when the oracle has been silent for more than `maxStalenessBlocks` blocks.
    function isStale() public view returns (bool) {
        return block.number - lastUpdatedBlock > maxStalenessBlocks;
    }

    /// @notice The LP fee a swap executed in this block would pay: MAX_FEE if the oracle is stale, otherwise the curve.
    /// @dev Does not account for `paused`; when paused, swaps revert instead of paying a fee.
    function currentFee() public view returns (uint24) {
        return isStale() ? MAX_FEE : previewDynamicFee();
    }

    // ---------------------------------------------------------------------
    // Hook callbacks
    // ---------------------------------------------------------------------

    function beforeInitialize(address, PoolKey calldata key, uint160)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (!key.fee.isDynamicFee()) revert MustUseDynamicFee();
        return IHooks.beforeInitialize.selector;
    }

    function beforeSwap(address sender, PoolKey calldata key, SwapParams calldata, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (paused) revert MandatePaused();

        PoolId poolId = key.toId();
        uint24 fee;
        if (isStale()) {
            fee = MAX_FEE;
            emit StaleOracleFailSafe(poolId, lastUpdatedBlock, block.number, fee);
        } else {
            fee = previewDynamicFee();
        }
        emit SwapShielded(poolId, sender, toxicityScore, fee);
        return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, fee | LPFeeLibrary.OVERRIDE_FEE_FLAG);
    }

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function afterSwap(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, int128)
    {
        revert HookNotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }
}
