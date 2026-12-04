import type { Address } from "viem";

/**
 * Contract addresses used by @parity/ens. Every address here was checked on-chain
 * (eth_getCode + selector probe) on 2026-12-04. Sources:
 *
 * - ENS (v1 + v2), mainnet and Sepolia: https://docs.ens.domains/learn/deployments
 *   (mirrors ensdomains/contracts-v2 branch `deploy/mainnet-v2-20261002`,
 *   contracts/deployments/{mainnet,sepolia}/*.json).
 * - ERC-8004 registries: https://github.com/erc-8004/erc-8004-contracts (README "Deployments").
 *
 * ENSv2 is the default ENS deployment on BOTH mainnet and Sepolia: the root registry's
 * `eth` subregistry is the ENSv2 ETHRegistry, and new .eth registrations go through the v2
 * ETHRegistrar. Names that have not migrated keep resolving through `ENSV1Resolver`, which
 * mirrors the legacy (v1) registry.
 */

export type EnsChainName = "mainnet" | "sepolia";

export interface EnsV2Deployment {
  rootRegistry: Address;
  ethRegistry: Address;
  ethRegistrar: Address;
  /** Resolver set on v2 entries that still live in ENSv1 (unmigrated names). */
  ensV1Resolver: Address;
  /** Implementation behind per-account PermissionedResolver proxies (EAC-enabled). */
  permissionedResolverImpl: Address;
  /** Factory used to deploy PermissionedResolver proxies. */
  verifiableFactory: Address;
  /** Factory used to deploy UserRegistry proxies (mainnet: UserRegistryFactory; Sepolia: VerifiableFactory). */
  userRegistryFactory: Address;
  userRegistryImpl: Address;
  publicResolverV2: Address;
  universalResolver: Address;
}

export interface EnsV1Deployment {
  registry: Address;
  nameWrapper: Address;
  publicResolver: Address;
}

export interface EnsChainConfig {
  name: EnsChainName;
  chainId: number;
  defaultRpcUrl: string;
  v2: EnsV2Deployment;
  v1: EnsV1Deployment;
}

export const ENS_CHAINS: Record<EnsChainName, EnsChainConfig> = {
  mainnet: {
    name: "mainnet",
    chainId: 1,
    defaultRpcUrl: "https://ethereum-rpc.publicnode.com",
    v2: {
      rootRegistry: "0x2553c09be6447beffdb86fa622ad41fb8f77a91e",
      ethRegistry: "0xf60aba43e1f7f3dab1186ff03b561401c9df85e2",
      ethRegistrar: "0xd6d8369e55c94ae8afa714e6cf7ab5be54d5cc81",
      ensV1Resolver: "0x394d8eb4a4fdf599384deab25f31d111d755c398",
      permissionedResolverImpl: "0x565b0f456a04ac9b48758190e90030623cff57c5",
      verifiableFactory: "0x77510ba162dfea3d8989e3f0928a691b345730d2",
      userRegistryFactory: "0x6b9bcaad92b05ed24d3e01950048b73e8633053f",
      userRegistryImpl: "0x3269b830b61b3186dc6d2f57cab118e2fbc3e2df",
      publicResolverV2: "0x66f9f566ff2f26309c1bd9134388478a801da3e1",
      universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    },
    v1: {
      registry: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
      nameWrapper: "0xD4416b13d2b3a9aBae7AcD5D6C2BbDBE25686401",
      publicResolver: "0xF29100983E058B709F3D539b0c765937B804AC15",
    },
  },
  sepolia: {
    name: "sepolia",
    chainId: 11155111,
    defaultRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
    v2: {
      rootRegistry: "0xb458d6a3a77919449d03e7a6903c26827c1ec43f",
      ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
      ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
      ensV1Resolver: "0x322b7581ca210a69c6d0e0d7c88a7688d2789cb0",
      permissionedResolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c",
      verifiableFactory: "0xda70306c98e97ece36f997a21368e53298572991",
      // Sepolia has no separate UserRegistryFactory; the docs use VerifiableFactory.
      userRegistryFactory: "0xda70306c98e97ece36f997a21368e53298572991",
      userRegistryImpl: "0x0822d199699f0a9d378617817a1439663234a126",
      publicResolverV2: "0xdc4a563d00f5c3012b699794eb9e13a561be386f",
      universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    },
    v1: {
      registry: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
      nameWrapper: "0x0635513f179D50A207757E05759CbD106d7dFcE8",
      publicResolver: "0xE99638b40E4Fff0129D56f03b55b6bbC4BBE49b5",
    },
  },
};

/**
 * ERC-8004 IdentityRegistry deployments (ERC-721 "AgentIdentity" proxies), keyed by EVM chain id.
 * Source: https://github.com/erc-8004/erc-8004-contracts#deployments
 * Hedera mainnet (295) is NOT listed there, so it is intentionally absent: set
 * ERC8004_REGISTRY_ADDRESS explicitly if you deploy or find one.
 */
export const ERC8004_IDENTITY_REGISTRIES: Record<number, Address> = {
  1: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  11155111: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
  296: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
};

/** Default JSON-RPC endpoints for chains the ERC-8004 / ENSIP-28 helpers may touch. */
export const DEFAULT_RPC_URLS: Record<number, string> = {
  1: "https://ethereum-rpc.publicnode.com",
  11155111: "https://ethereum-sepolia-rpc.publicnode.com",
  295: "https://mainnet.hashio.io/api",
  296: "https://testnet.hashio.io/api",
};

/** Hedera EVM chain ids (HIP-26 / chainlist). */
export const HEDERA_EVM_CHAIN_IDS = {
  "hedera:mainnet": 295,
  "hedera:testnet": 296,
  "hedera:previewnet": 297,
} as const;

export type HederaNetwork = keyof typeof HEDERA_EVM_CHAIN_IDS;

/** USDC HTS token ids (Circle). */
export const HEDERA_USDC_TOKEN_IDS: Record<HederaNetwork, string | null> = {
  "hedera:mainnet": "0.0.456858",
  "hedera:testnet": "0.0.429274",
  "hedera:previewnet": null,
};

/** ERC-165 id of IPermissionedResolverInitializable (ENSv2 PermissionedResolver). */
export const PERMISSIONED_RESOLVER_INTERFACE_ID = "0x33cc44a0" as const;

/** PermissionedResolverLib role bits (deployed version, contracts-v2 deploy/mainnet-v2-20261002). */
export const RESOLVER_ROLES = {
  ROLE_SET_ADDRESS: 1n << 0n,
  ROLE_SET_TEXT: 1n << 4n,
  ROLE_SET_CONTENTHASH: 1n << 8n,
  ROLE_SET_ABI: 1n << 12n,
  ROLE_SET_INTERFACE: 1n << 16n,
  ROLE_SET_NAME: 1n << 20n,
  ROLE_SET_DATA: 1n << 24n,
  ROLE_LINK: 1n << 28n,
  ROLE_CAN_NAME: 1n << 120n,
  ROLE_UPGRADE: 1n << 124n,
} as const;

/** RegistryRolesLib role bits (PermissionedRegistry / UserRegistry). */
export const REGISTRY_ROLES = {
  ROLE_REGISTRAR: 1n << 0n,
  ROLE_REGISTER_RESERVED: 1n << 4n,
  ROLE_SET_PARENT: 1n << 8n,
  ROLE_UNREGISTER: 1n << 12n,
  ROLE_RENEW: 1n << 16n,
  ROLE_SET_SUBREGISTRY: 1n << 20n,
  ROLE_SET_RESOLVER: 1n << 24n,
  ROLE_CAN_TRANSFER_ADMIN: (1n << 28n) << 128n,
  ROLE_SET_URI: 1n << 36n,
} as const;

/** Every role and its admin counterpart (one bit per nybble), as used in the ENS docs examples. */
export const EAC_ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n;

export const adminRole = (role: bigint): bigint => role << 128n;

export function resolveEnsChainName(value: string | undefined): EnsChainName {
  const v = (value ?? "mainnet").trim().toLowerCase();
  if (v === "mainnet" || v === "1" || v === "ethereum") return "mainnet";
  if (v === "sepolia" || v === "11155111") return "sepolia";
  throw new Error(`Unsupported ENS_CHAIN "${value}". Use "mainnet" or "sepolia".`);
}
