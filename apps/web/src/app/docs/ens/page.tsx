import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, OL, P, Pre, Table, UL } from "@/components/docs/prose";
import { ENS_ADDRESSES, MAINNET } from "@/components/docs/facts";

export const metadata: Metadata = { title: "ENS identity and mandate" };

export default function Ens() {
  return (
    <DocArticle
      href="/docs/ens"
      title={
        <>
          One name to find it, pay it, and <em>stop</em> it
        </>
      }
      lead={
        <>
          <strong>
            ENS is Parity&apos;s control plane: every cycle the agent reads its risk mandate from its own ENS name, and
            trading stops unless that name proves, through an ENSIP-25 record, that it belongs to the agent registered in
            ERC-8004.
          </strong>{" "}
          The owner of the name can pause or revoke the desk from any ENS client with one record change. The code is{" "}
          <C>contracts/ens</C> (<C>@parity/ens</C>); the full reference is <C>docs/ENS.md</C>.
        </>
      }
    >
      <H2 id="records">What the name carries</H2>
      <Table
        head={["Standard", "Record", "What it says"]}
        minWidth={40}
        rows={[
          [
            "ENSIP-25",
            <C key="a">agent-registration[&lt;registry&gt;][&lt;agentId&gt;]</C>,
            <>
              &quot;1&quot; means the name owner vouches for this ERC-8004 entry. The registry is an ERC-7930 address;
              on mainnet the key is <C>agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][id]</C>.
              Missing or empty means the mandate is inactive.
            </>,
          ],
          [
            "ENSIP-26",
            <>
              <C>agent-context</C>, <C>agent-endpoint[web|mcp|a2a]</C>, <C>agent-endpoint[x402|ucp]</C>
            </>,
            "A JSON context and the endpoints other agents call. MCP and A2A appear only if PARITY_MCP_URL / PARITY_A2A_URL are set; x402 and ucp are Parity extensions the spec does not define",
          ],
          [
            "ENSIP-28",
            <>
              <C>accounts[...]</C>, <C>accounts-chains</C>
            </>,
            "The EVM accounts the agent operates, each with an EIP-712 consent signed by that account",
          ],
          [
            "ENSIP-31",
            <C key="d">payment-preference</C>,
            <>
              How to pay it: USDC <C>{MAINNET.x402UsdcTokenId}</C> on Hedera mainnet, encoded on chain 295
            </>,
          ],
          [
            "ENSIP-1 / 11",
            <>
              <C>addr(60)</C>, <C>addr(0x80000000 | 295)</C>
            </>,
            "The agent's EVM key, and the Hedera account as a long-zero EVM address",
          ],
          [
            "Parity",
            <>
              <C>parity.paused</C>, <C>parity.revoked</C>
            </>,
            "The kill-switch. Either set to true stops the desk on its next read",
          ],
          [
            "Parity",
            <>
              <C>parity.maxNotionalUsd</C>, <C>maxSlippageBps</C>, <C>maxLtvBps</C>, <C>minRebalanceEvUsd</C>,{" "}
              <C>allowedPools</C>
            </>,
            <>
              The risk limits the kernel enforces. See <A href="/docs/risk-kernel">Risk kernel</A>
            </>,
          ],
          [
            "Parity",
            <>
              <C>parity.hederaAccount</C>, <C>parity.fleet</C>, <C>parity.role</C>
            </>,
            "The native Hedera id (ENSIP-28 cannot carry it) and fleet discovery",
          ],
        ]}
      />
      <P>
        ERC-8004 is the agent identity registry the ENSIP-25 record points at. Parity registers in the mainnet
        IdentityRegistry <C>{ENS_ADDRESSES.erc8004Mainnet}</C> by default (<C>ERC8004_CHAIN_ID=1</C>), with the agent URI{" "}
        <C>{"${X402_GATEWAY_URL}/agent.json"}</C>. Chain 296 selects the Hedera testnet registry{" "}
        <C>{ENS_ADDRESSES.erc8004Sepolia}</C>, which is also the Sepolia address.
      </P>

      <H2 id="runtime">How the agent reads it</H2>
      <P>
        <C>readEnsMandate</C> in <C>contracts/ens/src/mandate.ts</C> runs inside every cycle. It reads the ENSIP-25 record
        and the <C>parity.*</C> records through the Universal Resolver <C>{ENS_ADDRESSES.universalResolver}</C>, and in
        the same pass reads the ENSIP-26/28/31 profile and verifies every ENSIP-28 consent. The mandate is active only
        when all of these hold:
      </P>
      <UL>
        <li>the ENSIP-25 record for the configured registry and <C>ERC8004_AGENT_ID</C> is non-empty;</li>
        <li>
          <C>parity.paused</C> and <C>parity.revoked</C> are not <C>true</C>;
        </li>
        <li>
          if <C>ENS_REQUIRE_EAC_DELEGATION=true</C>, the agent key <C>ENS_AGENT_ADDRESS</C> still holds{" "}
          <C>ROLE_SET_TEXT</C> on every <C>parity.*</C> key, so revoking the delegation also stops the agent.
        </li>
      </UL>
      <Table
        head={["ensSource", "When", "Mandate"]}
        minWidth={34}
        rows={[
          [<C key="a">mainnet-live</C>, "A successful read on mainnet (sepolia-live on Sepolia)", "As read"],
          [<C key="b">cached</C>, <>The RPC failed, the last good read is under <C>ENS_MANDATE_MAX_STALENESS_MS</C> old (default 300000, five minutes)</>, "The last good read"],
          [<C key="c">unavailable</C>, "The RPC failed for longer, or the name or config is missing", "Inactive, every limit 0"],
          [<C key="d">local-fallback</C>, <><C>ENS_MANDATE_READ_MODE=fallback</C>, for local development only</>, "Active with default limits, not read from ENS"],
        ]}
      />
      <P>
        The mandate also drives the Uniswap hook: the agent sends <C>paused = true</C> whenever the mandate is inactive
        or revoked, and the hook then reverts every swap. The gateway refuses clearances on an inactive mandate.
      </P>

      <H2 id="kill-switch">The kill-switch</H2>
      <Pre title="contracts/ens · ens:set-mandate" lang="bash">{`
pnpm --filter @parity/ens ens:set-mandate pause             # owner: parity.paused=true
pnpm --filter @parity/ens ens:set-mandate pause --as-agent  # the agent pausing itself through EAC
pnpm --filter @parity/ens ens:set-mandate resume            # parity.paused=false
pnpm --filter @parity/ens ens:set-mandate revoke            # parity.revoked=true, until re-activated
pnpm --filter @parity/ens ens:set-mandate activate          # ENSIP-25 "1" + limits from env`}</Pre>
      <P>
        ENSv2 Enhanced Access Control (EAC) lets the owner delegate only the <C>parity.*</C> records to the agent&apos;s
        own key, so the agent can pause itself but can never rewrite its identity or payment records.
      </P>

      <H2 id="setup">Setting up a name</H2>
      <OL>
        <li>Register the parent name (for example <C>parity-vault.eth</C>) in the ENS app with the owner wallet.</li>
        <li>
          <C>ens:setup</C> creates the <C>desk</C> subname and its own PermissionedResolver, and prints{" "}
          <C>ENS_RESOLVER_ADDRESS</C>.
        </li>
        <li>
          <C>ens:register-erc8004</C> registers the agent URI and prints <C>ERC8004_AGENT_ID</C>; put it in{" "}
          <C>.env</C>.
        </li>
        <li>
          <C>ens:publish</C> writes the profile and mandate in one <C>multicall</C>.
        </li>
        <li>
          <C>ens:delegate grant</C> hands the <C>parity.*</C> keys to the agent key; <C>ens:delegate check</C> confirms.
        </li>
        <li>
          Optional: <C>ens:fleet</C> spawns subnames from <C>ENS_FLEET_JSON</C>. Then <C>ens:inspect</C> should print{" "}
          <C>&quot;source&quot;: &quot;mainnet-live&quot;</C> and <C>&quot;active&quot;: true</C>.
        </li>
      </OL>
      <P>
        Every write script accepts <C>--dry-run</C> (or <C>ENS_DRY_RUN=true</C>) to print the transactions without
        signing; a dry run needs only <C>ENS_OWNER_ADDRESS</C>. Run them as <C>pnpm --filter @parity/ens &lt;script&gt;</C>.
      </P>

      <Callout kind="caveat" title="Drafts and gaps">
        <p>
          ENSIP-25, 26, 28 and 31 and ERC-8004 are all drafts. ENSIP-28 only lists secp256k1 accounts, so an Ed25519
          Hedera key (the default for <C>HEDERA_OPERATOR_KEY</C>) cannot be listed; its id goes in{" "}
          <C>parity.hederaAccount</C> instead. EAC roles are scoped to the record key per resolver, which is why every
          agent or fleet name gets its own resolver. The ENSv1 fallback path for unmigrated parent names has not been
          exercised on-chain end to end.
        </p>
      </Callout>
    </DocArticle>
  );
}
