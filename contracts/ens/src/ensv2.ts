import {
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  getCreate2Address,
  keccak256,
  labelhash,
  namehash,
  parseAbi,
  stringToHex,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { normalize } from "viem/ens";
import { EAC_ALL_ROLES, REGISTRY_ROLES, adminRole, type EnsChainConfig } from "./constants.js";
import { PERMISSIONED_RESOLVER_ABI } from "./publish.js";

/**
 * ENSv2 helpers: hierarchical registries (RootRegistry -> ETHRegistry -> UserRegistry ...),
 * per-account PermissionedResolver proxies, and the legacy ENSv1 path for unmigrated names.
 * Docs: https://docs.ens.domains/ensv2/overview, /ensv2/subnames, /ensv2/verifiable-factory.
 * ABIs: ensdomains/contracts-v2 (branch deploy/mainnet-v2-20261002).
 */

export const REGISTRY_ABI = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))",
  "function getOwner(uint256 anyId) view returns (address)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function setResolver(uint256 anyId, address resolver)",
  "function initialize((address account, uint256 roleBitmap)[] grants)",
]);

export const FACTORY_ABI = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "function proxyLogic() view returns (address)",
  "event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)",
]);

export const V1_REGISTRY_ABI = parseAbi([
  "function owner(bytes32 node) view returns (address)",
  "function resolver(bytes32 node) view returns (address)",
  "function setSubnodeRecord(bytes32 node, bytes32 label, address owner, address resolver, uint64 ttl)",
]);

export const NAME_WRAPPER_ABI = parseAbi([
  "function getData(uint256 id) view returns (address owner, uint32 fuses, uint64 expiry)",
  "function setSubnodeRecord(bytes32 parentNode, string label, address owner, address resolver, uint64 ttl, uint32 fuses, uint64 expiry) returns (bytes32)",
]);

export const STATUS_REGISTERED = 2;

/** Roles given to the owner of a subname we register (manage resolver/subregistry/renew, transferable). */
export const SUBNAME_OWNER_ROLES =
  REGISTRY_ROLES.ROLE_SET_RESOLVER |
  adminRole(REGISTRY_ROLES.ROLE_SET_RESOLVER) |
  REGISTRY_ROLES.ROLE_SET_SUBREGISTRY |
  adminRole(REGISTRY_ROLES.ROLE_SET_SUBREGISTRY) |
  REGISTRY_ROLES.ROLE_RENEW |
  adminRole(REGISTRY_ROLES.ROLE_RENEW) |
  REGISTRY_ROLES.ROLE_CAN_TRANSFER_ADMIN;

export interface PlannedTx {
  to: Address;
  data: Hex;
  description: string;
}

/** Docs: salt = keccak256(abi.encode(keccak256("OwnedResolver"), owner, version)). */
export function ownedResolverSalt(owner: Address, version: bigint): bigint {
  return BigInt(
    keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }],
        [keccak256(stringToHex("OwnedResolver")), owner, version]
      )
    )
  );
}

/** Docs: salt = keccak256(abi.encode(keccak256("UserRegistry"), namehash(name), version)). */
export function userRegistrySalt(name: string, version: bigint): bigint {
  return BigInt(
    keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }],
        [keccak256(stringToHex("UserRegistry")), namehash(normalize(name)), version]
      )
    )
  );
}

/** VerifiableFactory CREATE2 address prediction (docs: /ensv2/verifiable-factory). */
export function predictProxyAddress(p: { factoryAddress: Address; proxyLogic: Address; deployer: Address; salt: bigint }): Address {
  const outerSalt = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [p.deployer, p.salt]));
  const initCode = concat(["0x3d604d80600a3d3981f3363d3d373d3d3d363d73", p.proxyLogic, "0x5af43d82803e903d91602b57fd5bf3", outerSalt]);
  return getCreate2Address({ from: p.factoryAddress, salt: outerSalt, bytecodeHash: keccak256(initCode) });
}

export interface RegistryEntry {
  registry: Address;
  label: string;
  subregistry: Address | null;
  resolver: Address | null;
  status: number;
  expiry: bigint;
  owner: Address | null;
}

/**
 * Walk ENSv2 registries from the RootRegistry to the entry of `name`.
 * Returns null when an intermediate registry is missing (name not in ENSv2).
 */
export async function locateV2Entry(client: PublicClient, chain: EnsChainConfig, name: string): Promise<RegistryEntry | null> {
  const labels = normalize(name).split(".").reverse(); // ["eth", "parity-vault", "desk"]
  let registry: Address = chain.v2.rootRegistry;
  for (let i = 0; i < labels.length - 1; i++) {
    const sub = await client.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "getSubregistry", args: [labels[i]] });
    if (!sub || sub === zeroAddress) return null;
    registry = sub;
  }
  const label = labels[labels.length - 1];
  const id = BigInt(labelhash(label));
  const [subregistry, resolver, state] = await Promise.all([
    client.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "getSubregistry", args: [label] }),
    client.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "getResolver", args: [label] }),
    client.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "getState", args: [id] }),
  ]);
  return {
    registry,
    label,
    subregistry: subregistry === zeroAddress ? null : subregistry,
    resolver: resolver === zeroAddress ? null : resolver,
    status: state.status,
    expiry: state.expiry,
    owner: state.status === STATUS_REGISTERED ? state.latestOwner : null,
  };
}

async function hasCode(client: PublicClient, address: Address): Promise<boolean> {
  const code = await client.getCode({ address });
  return !!code && code !== "0x";
}

/** Plan (or reuse) a PermissionedResolver proxy owned by `owner`. */
export async function planPermissionedResolver(
  client: PublicClient,
  chain: EnsChainConfig,
  owner: Address,
  version: bigint
): Promise<{ resolver: Address; txs: PlannedTx[] }> {
  const salt = ownedResolverSalt(owner, version);
  const proxyLogic = await client.readContract({ address: chain.v2.verifiableFactory, abi: FACTORY_ABI, functionName: "proxyLogic" });
  const resolver = predictProxyAddress({ factoryAddress: chain.v2.verifiableFactory, proxyLogic, deployer: owner, salt });
  if (await hasCode(client, resolver)) return { resolver, txs: [] };
  const init = encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "initialize",
    args: [[{ account: owner, roleBitmap: EAC_ALL_ROLES }], []],
  });
  return {
    resolver,
    txs: [
      {
        to: chain.v2.verifiableFactory,
        data: encodeFunctionData({ abi: FACTORY_ABI, functionName: "deployProxy", args: [chain.v2.permissionedResolverImpl, salt, init] }),
        description: `deploy PermissionedResolver proxy for ${owner} (salt version ${version}) -> ${resolver}`,
      },
    ],
  };
}

export interface SubnamePlanInput {
  parentName: string;
  label: string;
  /** Account that sends the txs (parent owner / registry admin). */
  sender: Address;
  /** Owner of the new subname (defaults to sender). */
  subnameOwner?: Address;
  /** Existing resolver to use; otherwise a PermissionedResolver proxy is planned. */
  resolver?: Address;
  resolverSaltVersion?: bigint;
  registrySaltVersion?: bigint;
  /** Override the expiry (seconds). Defaults to the parent's expiry. */
  expiry?: bigint;
}

export interface SubnamePlan {
  fullName: string;
  path: "ensv2" | "ensv1-namewrapper" | "ensv1-registry";
  resolver: Address;
  subregistry: Address | null;
  txs: PlannedTx[];
  notes: string[];
}

/**
 * Plan the transactions that create `<label>.<parentName>` with its own resolver.
 * ENSv2 (default on mainnet + Sepolia): deploy a UserRegistry for the parent if it has none,
 * attach it with setSubregistry, then register(label, owner, 0x0, resolver, roles, expiry).
 * ENSv1 (parent not migrated; its v2 entry points at ENSV1Resolver): NameWrapper.setSubnodeRecord
 * if the parent is wrapped, else ENSRegistry.setSubnodeRecord.
 */
export async function planSubnameSetup(client: PublicClient, chain: EnsChainConfig, input: SubnamePlanInput): Promise<SubnamePlan> {
  const parentName = normalize(input.parentName);
  const label = normalize(input.label);
  if (label.includes(".")) throw new Error("label must be a single label");
  const fullName = `${label}.${parentName}`;
  const owner = getAddress(input.subnameOwner ?? input.sender);
  const notes: string[] = [];
  const txs: PlannedTx[] = [];

  const parent = await locateV2Entry(client, chain, parentName);
  const isLegacy =
    !parent ||
    (parent.subregistry === null && parent.resolver !== null && getAddress(parent.resolver) === getAddress(chain.v2.ensV1Resolver));

  // Resolver (PermissionedResolver proxy unless provided). Works for v1 subnames too: any resolver
  // address can be set in the v1 registry, and ENSV1Resolver forwards resolution to it.
  let resolver: Address;
  if (input.resolver) {
    resolver = getAddress(input.resolver);
  } else {
    const r = await planPermissionedResolver(client, chain, input.sender, input.resolverSaltVersion ?? 0n);
    resolver = r.resolver;
    txs.push(...r.txs);
  }

  if (isLegacy) {
    const parentNode = namehash(parentName);
    const v1Owner = await client.readContract({ address: chain.v1.registry, abi: V1_REGISTRY_ABI, functionName: "owner", args: [parentNode] });
    if (v1Owner === zeroAddress) throw new Error(`${parentName} is not registered in ENSv2 or ENSv1 on ${chain.name}`);
    if (getAddress(v1Owner) === getAddress(chain.v1.nameWrapper)) {
      const [wrappedOwner, , parentExpiry] = await client.readContract({
        address: chain.v1.nameWrapper,
        abi: NAME_WRAPPER_ABI,
        functionName: "getData",
        args: [BigInt(parentNode)],
      });
      if (getAddress(wrappedOwner) !== getAddress(input.sender)) notes.push(`WARNING: wrapped parent owner is ${wrappedOwner}, not sender ${input.sender}`);
      txs.push({
        to: chain.v1.nameWrapper,
        data: encodeFunctionData({
          abi: NAME_WRAPPER_ABI,
          functionName: "setSubnodeRecord",
          args: [parentNode, label, owner, resolver, 0n, 0, input.expiry ?? parentExpiry],
        }),
        description: `NameWrapper.setSubnodeRecord(${fullName}, owner=${owner}, resolver=${resolver})`,
      });
      notes.push("Parent is an unmigrated, wrapped ENSv1 name: subname created through the NameWrapper.");
      return { fullName, path: "ensv1-namewrapper", resolver, subregistry: null, txs, notes };
    }
    if (getAddress(v1Owner) !== getAddress(input.sender)) notes.push(`WARNING: v1 parent owner is ${v1Owner}, not sender ${input.sender}`);
    txs.push({
      to: chain.v1.registry,
      data: encodeFunctionData({ abi: V1_REGISTRY_ABI, functionName: "setSubnodeRecord", args: [parentNode, labelhash(label), owner, resolver, 0n] }),
      description: `ENSRegistry.setSubnodeRecord(${fullName}, owner=${owner}, resolver=${resolver})`,
    });
    notes.push("Parent is an unmigrated, unwrapped ENSv1 name: subname created in the legacy registry.");
    return { fullName, path: "ensv1-registry", resolver, subregistry: null, txs, notes };
  }

  if (parent!.status !== STATUS_REGISTERED) throw new Error(`${parentName} is not registered in ENSv2 on ${chain.name}`);
  if (parent!.owner && getAddress(parent!.owner) !== getAddress(input.sender)) {
    notes.push(`NOTE: ${parentName} owner is ${parent!.owner}; sender ${input.sender} needs ROLE_SET_SUBREGISTRY / registrar roles.`);
  }

  // Subregistry for the parent.
  let subregistry = parent!.subregistry;
  let subregistryIsNew = false;
  if (!subregistry) {
    const salt = userRegistrySalt(parentName, input.registrySaltVersion ?? 0n);
    const proxyLogic = await client.readContract({ address: chain.v2.userRegistryFactory, abi: FACTORY_ABI, functionName: "proxyLogic" });
    subregistry = predictProxyAddress({ factoryAddress: chain.v2.userRegistryFactory, proxyLogic, deployer: input.sender, salt });
    if (!(await hasCode(client, subregistry))) {
      const init = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "initialize", args: [[{ account: input.sender, roleBitmap: EAC_ALL_ROLES }]] });
      txs.push({
        to: chain.v2.userRegistryFactory,
        data: encodeFunctionData({ abi: FACTORY_ABI, functionName: "deployProxy", args: [chain.v2.userRegistryImpl, salt, init] }),
        description: `deploy UserRegistry proxy for ${parentName} -> ${subregistry}`,
      });
      subregistryIsNew = true;
    }
    txs.push({
      to: parent!.registry,
      data: encodeFunctionData({ abi: REGISTRY_ABI, functionName: "setSubregistry", args: [BigInt(labelhash(parent!.label)), subregistry] }),
      description: `setSubregistry(${parentName} -> ${subregistry})`,
    });
  }

  const id = BigInt(labelhash(label));
  let existing: { status: number; resolver: Address } | null = null;
  if (!subregistryIsNew) {
    const [state, currentResolver] = await Promise.all([
      client.readContract({ address: subregistry, abi: REGISTRY_ABI, functionName: "getState", args: [id] }),
      client.readContract({ address: subregistry, abi: REGISTRY_ABI, functionName: "getResolver", args: [label] }),
    ]);
    existing = { status: state.status, resolver: currentResolver };
  }

  if (existing && existing.status === STATUS_REGISTERED) {
    if (getAddress(existing.resolver) !== resolver) {
      txs.push({
        to: subregistry,
        data: encodeFunctionData({ abi: REGISTRY_ABI, functionName: "setResolver", args: [id, resolver] }),
        description: `setResolver(${fullName} -> ${resolver})`,
      });
    } else {
      notes.push(`${fullName} already registered with resolver ${resolver}.`);
    }
  } else {
    const expiry = input.expiry ?? parent!.expiry;
    txs.push({
      to: subregistry,
      data: encodeFunctionData({ abi: REGISTRY_ABI, functionName: "register", args: [label, owner, zeroAddress, resolver, SUBNAME_OWNER_ROLES, expiry] }),
      description: `register(${fullName}, owner=${owner}, resolver=${resolver}, expiry=${expiry})`,
    });
  }
  return { fullName, path: "ensv2", resolver, subregistry, txs, notes };
}
