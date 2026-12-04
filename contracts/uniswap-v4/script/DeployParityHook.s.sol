// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {ParityLvrShieldHook} from "../src/ParityLvrShieldHook.sol";

/// @notice Minimal CREATE2 salt miner for Uniswap v4 hook addresses (v4-periphery's HookMiner is not vendored here).
/// @dev v4 encodes hook permissions in the lowest 14 bits of the hook address (Hooks.ALL_HOOK_MASK). We search for a
///      salt whose CREATE2 address has EXACTLY `flags` set in those bits, and no code deployed yet.
library ParityHookMiner {
    error SaltNotFound();

    function computeAddress(address deployer, bytes32 salt, bytes32 initCodeHash) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), deployer, salt, initCodeHash)))));
    }

    function find(address deployer, uint160 flags, bytes memory initCode, uint256 startSalt, uint256 maxIterations)
        internal
        view
        returns (address hookAddress, bytes32 salt)
    {
        flags = flags & Hooks.ALL_HOOK_MASK;
        bytes32 initCodeHash = keccak256(initCode);
        for (uint256 i = startSalt; i < startSalt + maxIterations; i++) {
            salt = bytes32(i);
            hookAddress = computeAddress(deployer, salt, initCodeHash);
            if (uint160(hookAddress) & Hooks.ALL_HOOK_MASK == flags && hookAddress.code.length == 0) {
                return (hookAddress, salt);
            }
        }
        revert SaltNotFound();
    }
}

/// @notice Official Uniswap v4 PoolManager addresses, copied verbatim from
///         https://developers.uniswap.org/docs/protocols/v4/deployments (fetched 2026-12-04).
library ParityV4Addresses {
    uint256 internal constant ETHEREUM = 1;
    uint256 internal constant UNICHAIN = 130;
    uint256 internal constant UNICHAIN_SEPOLIA = 1301;
    uint256 internal constant SEPOLIA = 11155111;

    function poolManager(uint256 chainId) internal pure returns (address) {
        if (chainId == UNICHAIN) return 0x1F98400000000000000000000000000000000004;
        if (chainId == ETHEREUM) return 0x000000000004444c5dc75cB358380D2e3dE08A90;
        if (chainId == UNICHAIN_SEPOLIA) return 0x00B036B58a818B1BC34d502D3fE730Db729e62AC;
        if (chainId == SEPOLIA) return 0xE03A1074c86CFeDd5C142C4F04F1a1536e203543;
        return address(0);
    }

    /// @dev ~30 minutes of blocks: Unichain produces 1s blocks, Ethereum/Sepolia 12s blocks.
    function defaultMaxStalenessBlocks(uint256 chainId) internal pure returns (uint256) {
        if (chainId == ETHEREUM || chainId == SEPOLIA) return 150;
        return 1800;
    }

    function isMainnet(uint256 chainId) internal pure returns (bool) {
        return chainId == ETHEREUM || chainId == UNICHAIN;
    }

    /// @dev Mainnet runs spend real ETH on gas, so they must be explicitly confirmed with CONFIRM_MAINNET=true.
    function requireMainnetConfirmation(bool confirmed) internal view {
        if (isMainnet(block.chainid)) require(confirmed, "Mainnet run: set CONFIRM_MAINNET=true to proceed");
    }
}

/// @title DeployParityHook
/// @notice Mines a CREATE2 salt and deploys ParityLvrShieldHook through the canonical CREATE2 deployer so the hook
///         address carries exactly the BEFORE_INITIALIZE and BEFORE_SWAP permission bits.
///
/// Env:
///   HOOK_OWNER            owner (admin) of the hook (required)
///   HOOK_ORACLE           Parity agent address allowed to call setToxicityOracle (required)
///   POOL_MANAGER          optional override; defaults to the official v4 PoolManager for block.chainid
///                         (Unichain 130, Ethereum 1, Unichain Sepolia 1301, Sepolia 11155111; see ParityV4Addresses)
///   MAX_STALENESS_BLOCKS  optional; default ~30 min of blocks (1800 on Unichain, 150 on Ethereum/Sepolia)
///   HOOK_SALT_START       optional first salt to try (default 0)
///   CONFIRM_MAINNET       must be "true" on chain 1 or 130
///
/// Usage (Unichain mainnet, the default target):
///   CONFIRM_MAINNET=true forge script script/DeployParityHook.s.sol:DeployParityHook \
///     --rpc-url https://mainnet.unichain.org --private-key $DEPLOYER_PRIVATE_KEY --broadcast
contract DeployParityHook is Script {
    /// @dev Canonical deterministic-deployment-proxy (Arachnid). Same address on every EVM chain.
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    uint160 internal constant HOOK_FLAGS = uint160(Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG);
    uint256 internal constant MAX_MINING_ITERATIONS = 500_000;

    function run() external returns (ParityLvrShieldHook hook) {
        ParityV4Addresses.requireMainnetConfirmation(vm.envOr("CONFIRM_MAINNET", false));
        address poolManager = vm.envOr("POOL_MANAGER", ParityV4Addresses.poolManager(block.chainid));
        address owner = vm.envAddress("HOOK_OWNER");
        address oracle = vm.envAddress("HOOK_ORACLE");
        uint256 maxStalenessBlocks =
            vm.envOr("MAX_STALENESS_BLOCKS", ParityV4Addresses.defaultMaxStalenessBlocks(block.chainid));
        uint256 saltStart = vm.envOr("HOOK_SALT_START", uint256(0));

        require(poolManager != address(0), "No official PoolManager for this chain: set POOL_MANAGER");
        require(poolManager.code.length > 0, "POOL_MANAGER has no code on this chain");
        require(CREATE2_DEPLOYER.code.length > 0, "CREATE2 deployer missing on this chain");

        hook = deploy(IPoolManager(poolManager), owner, oracle, maxStalenessBlocks, saltStart);
    }

    function deploy(
        IPoolManager poolManager,
        address owner,
        address oracle,
        uint256 maxStalenessBlocks,
        uint256 saltStart
    ) public returns (ParityLvrShieldHook hook) {
        bytes memory initCode = abi.encodePacked(
            type(ParityLvrShieldHook).creationCode, abi.encode(poolManager, owner, oracle, maxStalenessBlocks)
        );
        (address expected, bytes32 salt) =
            ParityHookMiner.find(CREATE2_DEPLOYER, HOOK_FLAGS, initCode, saltStart, MAX_MINING_ITERATIONS);

        console2.log("chainId:", block.chainid);
        console2.log("PoolManager:", address(poolManager));
        console2.log("Mined hook address:", expected);
        console2.log("Salt:");
        console2.logBytes32(salt);

        vm.startBroadcast();
        // The deterministic deployer takes `salt ++ initCode` as raw calldata and returns the 20-byte address.
        (bool ok, bytes memory ret) = CREATE2_DEPLOYER.call(abi.encodePacked(salt, initCode));
        vm.stopBroadcast();

        require(ok, "CREATE2 deployment failed");
        // forge-lint: disable-next-line(unsafe-typecast)
        require(ret.length == 20 && address(bytes20(ret)) == expected, "CREATE2 address mismatch");
        require(expected.code.length > 0, "hook has no code");

        hook = ParityLvrShieldHook(expected);
        require(address(hook.poolManager()) == address(poolManager), "poolManager mismatch");

        console2.log("ParityLvrShieldHook deployed at:", address(hook));
        console2.log("  owner:", hook.owner());
        console2.log("  guardianOracle:", hook.guardianOracle());
        console2.log("  maxStalenessBlocks:", hook.maxStalenessBlocks());
        console2.log("  currentFee (hundredths of a bip):", uint256(hook.currentFee()));
    }
}
