import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, P, Pre, Table } from "@/components/docs/prose";
import { GATEWAY_URL } from "@/components/docs/facts";

export const metadata: Metadata = { title: "Agents and integrations" };

export default function Agents() {
  return (
    <DocArticle
      href="/docs/agents"
      title={
        <>
          Built to be <em>found</em> by other agents
        </>
      }
      lead={
        <>
          <strong>
            Other agents find Parity through its ENS name, two machine-readable cards on the gateway, and an announcement
            on HCS, and they pay it over x402, most easily through the Hedera Agent Kit plugin.
          </strong>{" "}
          Parity is itself an Agent Kit agent: it trades through the same toolkit it sells a plugin for.
        </>
      }
    >
      <H2 id="discovery">Discovery surfaces</H2>
      <Table
        head={["Where", "Format", "What it is for"]}
        minWidth={40}
        rows={[
          [
            <A key="a" href={`${GATEWAY_URL}/agent.json`}>/agent.json</A>,
            "ERC-8004 registration-v1",
            "The agent URI registered in the ERC-8004 IdentityRegistry. Also at /.well-known/agent-registration.json",
          ],
          [
            <A key="b" href={`${GATEWAY_URL}/.well-known/ucp`}>/.well-known/ucp</A>,
            <C key="b2">ucp.agent-card.v1</C>,
            "Identity, audit topics, live x402 prices, guarantee policy, track record and plugin tools. Also at /ucp.json",
          ],
          [
            "ENS name",
            "ENSIP-25/26/28/31 records",
            <>
              Endpoints, payment preference and the mandate. See <A href="/docs/ens">ENS identity and mandate</A>
            </>,
          ],
          [
            "HCS decision topic",
            <C key="d">parity.agent-card.v1</C>,
            "Published once when the agent starts: name, account, ENS name, ERC-8004 registry and id, gateway URL and topic ids",
          ],
        ]}
      />

      <H2 id="erc8004">The ERC-8004 registration file</H2>
      <P>
        The gateway builds it with <C>buildErc8004Registration</C> from <C>@parity/ens</C>. <C>services</C> lists the
        web, A2A, MCP, ENS and x402 endpoints that are configured, then adds the UCP card and a <C>hedera</C> entry of
        the form <C>network:account</C>. <C>active</C> is true only once the agent has pushed real data and the ENS
        mandate is active. <C>registrations</C> is filled when <C>ERC8004_AGENT_ID</C> is set.
      </P>
      <Pre title="GET /agent.json" lang="json">{`
{
  "type": "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  "name": "Parity",
  "description": "...",
  "services": [
    { "name": "ENS", "endpoint": "<ENS_SUBNAME>", "version": "v1" },
    { "name": "x402", "endpoint": "<X402_GATEWAY_URL>/x402" },
    { "name": "UCP", "endpoint": "<X402_GATEWAY_URL>/.well-known/ucp" },
    { "name": "hedera", "endpoint": "hedera:mainnet:0.0.x" }
  ],
  "x402Support": true,
  "active": true,
  "registrations": [{ "agentId": 1, "agentRegistry": "eip155:1:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" }]
}`}</Pre>

      <H2 id="ucp">The UCP card</H2>
      <Pre title="GET /.well-known/ucp" lang="json">{`
{
  "schema": "ucp.agent-card.v1",
  "name": "Parity",
  "description": "...",
  "url": "<X402_GATEWAY_URL or null>",
  "identity": { "ensName", "erc8004Registry", "erc8004AgentId", "hederaAccountId", "network" },
  "auditTopics": { "decisionsTopicId", "pnlTopicId", "trackTopicId" },
  "x402": {
    "facilitatorUrl", "network", "asset",
    "endpoints": [{ "method", "path", "priceUsd", "description" }],
    "pricing": EndpointPricing
  },
  "guarantee": { "policy", "claimUrl": "/guarantee/claim" },
  "trackRecord": TrackRecordSummary,
  "plugin": {
    "package": "@parity/hedera-agent-kit-plugin",
    "tools": ["parity_check_swap_safety", "parity_get_toxicity_quote", "parity_claim_guarantee"]
  }
}`}</Pre>

      <H2 id="buyers">Ways to buy</H2>
      <Table
        head={["Tool", "Where", "Use it when"]}
        minWidth={38}
        rows={[
          [
            "Agent Kit plugin",
            <C key="a">packages/parity-plugin</C>,
            <>
              Your agent runs on Hedera Agent Kit v4. See <A href="/docs/plugin">Hedera Agent Kit plugin</A>
            </>,
          ],
          ["ParityClient", <C key="b">@parity/hedera-agent-kit-plugin</C>, "You want typed calls and the spend cap without Agent Kit"],
          [
            "parity-quote CLI",
            <C key="c">packages/client-cli</C>,
            <>
              A one-off paid toxicity quote from a terminal: <C>pnpm quote</C>. Without buyer keys it shows the 402
              challenge
            </>,
          ],
          ["Any x402 client", <C key="d">@x402/fetch + @x402/hedera</C>, "You already speak x402: use the exact scheme on hedera:mainnet"],
        ]}
      />

      <H2 id="self">Parity as an Agent Kit agent</H2>
      <P>
        <C>ParityHederaExecutor</C> in <C>apps/agent/src/executor.ts</C> builds a <C>HederaAgentAPI</C> in{" "}
        <C>AgentMode.AUTONOMOUS</C> with the core account, token and consensus plugins plus{" "}
        <C>saucer-swap-plugin</C>. It quotes with the SaucerSwap plugin&apos;s V2 quote tool and swaps with{" "}
        <C>swap_v2_tool</C>; HCS messages go out directly through <C>@hiero-ledger/sdk</C> so the actual fee can be read
        back from each record.
      </P>

      <Callout kind="caveat" title="Which card is where">
        <C>/agent.json</C> is the ERC-8004 registration file. Prices and the guarantee policy are in the UCP card at{" "}
        <C>/ucp.json</C> or <C>/.well-known/ucp</C>, which is what the plugin&apos;s <C>getAgentCard</C> reads.
      </Callout>
    </DocArticle>
  );
}
