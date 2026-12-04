import assert from "node:assert/strict";
import test from "node:test";
import { AgentMode, BaseTool, TOOL_TYPE, ToolDiscovery } from "@hashgraph/hedera-agent-kit";
import { saucerSwapPlugin } from "saucer-swap-plugin";
import {
  checkSwapSafetyParameters,
  claimGuaranteeParameters,
  createParityPlugin,
  getToxicityQuoteParameters,
  PARITY_CHECK_SWAP_SAFETY_TOOL,
  PARITY_CLAIM_GUARANTEE_TOOL,
  PARITY_GET_AGENT_CARD_TOOL,
  PARITY_GET_TOXICITY_QUOTE_TOOL,
  PARITY_PAID_TOOLS,
  parityPluginToolNames,
} from "../dist/index.js";
import { GATEWAY } from "./helpers.ts";

const context = { accountId: "0.0.4242", mode: AgentMode.AUTONOMOUS };

test("tool name constants are stable", () => {
  assert.deepEqual(parityPluginToolNames, {
    GET_AGENT_CARD_TOOL: "parity_get_agent_card",
    GET_TOXICITY_QUOTE_TOOL: "parity_get_toxicity_quote",
    CHECK_SWAP_SAFETY_TOOL: "parity_check_swap_safety",
    CLAIM_GUARANTEE_TOOL: "parity_claim_guarantee",
  });
  assert.deepEqual([...PARITY_PAID_TOOLS].sort(), [PARITY_CHECK_SWAP_SAFETY_TOOL, PARITY_GET_TOXICITY_QUOTE_TOOL].sort());
});

test("plugin matches the Agent Kit v4 Plugin shape", () => {
  const plugin = createParityPlugin({ gatewayUrl: GATEWAY });
  assert.equal(plugin.name, "parity-hedera-agent-kit-plugin");
  assert.equal(typeof plugin.version, "string");
  assert.ok(plugin.description && plugin.description.length > 20);
  const tools = plugin.tools(context);
  assert.deepEqual(
    tools.map((t) => t.method).sort(),
    [PARITY_CHECK_SWAP_SAFETY_TOOL, PARITY_CLAIM_GUARANTEE_TOOL, PARITY_GET_AGENT_CARD_TOOL, PARITY_GET_TOXICITY_QUOTE_TOOL].sort()
  );
  for (const tool of tools) {
    assert.ok(tool instanceof BaseTool, `${tool.method} extends BaseTool`);
    assert.equal(typeof tool.execute, "function");
    assert.equal(typeof tool.outputParser, "function");
    assert.ok(tool.name.length > 0);
    assert.ok(tool.description.length > 200, `${tool.method} has an LLM-grade description`);
    assert.equal(typeof tool.parameters.safeParse, "function", `${tool.method} parameters is a zod schema`);
  }
});

test("tool types: paid tools are transactions, discovery is a query", () => {
  const byMethod = new Map(createParityPlugin({ gatewayUrl: GATEWAY }).tools(context).map((t) => [t.method, t]));
  assert.equal(byMethod.get(PARITY_GET_AGENT_CARD_TOOL)!.toolType, TOOL_TYPE.QUERY);
  assert.equal(byMethod.get(PARITY_GET_TOXICITY_QUOTE_TOOL)!.toolType, TOOL_TYPE.TRANSACTION);
  assert.equal(byMethod.get(PARITY_CHECK_SWAP_SAFETY_TOOL)!.toolType, TOOL_TYPE.TRANSACTION);
  assert.equal(byMethod.get(PARITY_CLAIM_GUARANTEE_TOOL)!.toolType, TOOL_TYPE.OTHER);
});

test("descriptions state cost, the spend cap and the guarantee workflow", () => {
  const plugin = createParityPlugin({
    gatewayUrl: GATEWAY,
    maxPaymentUsd: 0.1,
    payer: { accountId: "0.0.4242", privateKey: "0x" + "11".repeat(32) },
  });
  const byMethod = new Map(plugin.tools(context).map((t) => [t.method, t.description]));
  const safety = byMethod.get(PARITY_CHECK_SWAP_SAFETY_TOOL)!;
  assert.match(safety, /^\s*PAID/);
  assert.match(safety, /\$0\.1000/);
  assert.match(safety, /BEFORE executing a swap/);
  assert.match(safety, /parity_claim_guarantee/);
  assert.match(safety, /swap_v2_tool/);
  assert.match(safety, /0\.0\.4242/, "names the paying account the guarantee is bound to");
  assert.match(byMethod.get(PARITY_GET_TOXICITY_QUOTE_TOOL)!, /^\s*PAID/);
  assert.match(byMethod.get(PARITY_GET_TOXICITY_QUOTE_TOOL)!, /NO guarantee/);
  assert.match(byMethod.get(PARITY_GET_AGENT_CARD_TOOL)!, /^\s*FREE/);
  assert.match(byMethod.get(PARITY_CLAIM_GUARANTEE_TOOL)!, /^\s*FREE/);
  assert.match(byMethod.get(PARITY_CLAIM_GUARANTEE_TOOL)!, /REFUNDED[\s\S]*HONORED[\s\S]*REJECTED/);
});

test("ToolDiscovery loads Parity next to saucer-swap-plugin without name conflicts", () => {
  const configuration = { plugins: [saucerSwapPlugin, createParityPlugin({ gatewayUrl: GATEWAY })], context };
  const tools = ToolDiscovery.createFromConfiguration(configuration).getAllTools(context, configuration);
  const methods = tools.map((t) => t.method);
  assert.equal(new Set(methods).size, methods.length);
  for (const name of Object.values(parityPluginToolNames)) assert.ok(methods.includes(name), name);
  assert.ok(methods.includes("swap_v2_tool"));

  const filtered = ToolDiscovery.createFromConfiguration({ ...configuration, tools: [PARITY_CHECK_SWAP_SAFETY_TOOL] }).getAllTools(context, {
    ...configuration,
    tools: [PARITY_CHECK_SWAP_SAFETY_TOOL],
  });
  assert.deepEqual(filtered.map((t) => t.method), [PARITY_CHECK_SWAP_SAFETY_TOOL]);
});

test("check_swap_safety schema", () => {
  const schema = checkSwapSafetyParameters();
  assert.ok(schema.safeParse({ side: "SELL_HBAR", amountIn: 1, maxSlippageBps: 100 }).success);
  assert.ok(schema.safeParse({ side: "BUY_HBAR", amountIn: 0.5, maxSlippageBps: 50, callerAgentId: "team-x" }).success);
  assert.ok(!schema.safeParse({ side: "SELL", amountIn: 1, maxSlippageBps: 100 }).success, "unknown side");
  assert.ok(!schema.safeParse({ side: "SELL_HBAR", amountIn: 0, maxSlippageBps: 100 }).success, "zero amount");
  assert.ok(!schema.safeParse({ side: "SELL_HBAR", amountIn: -1, maxSlippageBps: 100 }).success, "negative amount");
  assert.ok(!schema.safeParse({ side: "SELL_HBAR", amountIn: 1, maxSlippageBps: 12.5 }).success, "fractional bps");
  assert.ok(!schema.safeParse({ side: "SELL_HBAR", amountIn: 1, maxSlippageBps: 0 }).success, "zero bps");
  assert.ok(!schema.safeParse({ side: "SELL_HBAR", amountIn: 1, maxSlippageBps: 9000 }).success, "absurd bps");
  assert.ok(!schema.safeParse({ side: "SELL_HBAR", maxSlippageBps: 100 }).success, "amountIn required");
});

test("claim_guarantee schema accepts SDK and mirror-node transaction ids only", () => {
  const schema = claimGuaranteeParameters();
  assert.ok(schema.safeParse({ clearanceId: "clr_1", transactionId: "0.0.4242@1796412000.123456789" }).success);
  assert.ok(schema.safeParse({ clearanceId: "clr_1", transactionId: "0.0.4242-1796412000-123456789" }).success);
  assert.ok(!schema.safeParse({ clearanceId: "clr_1", transactionId: "0xdeadbeef" }).success);
  assert.ok(!schema.safeParse({ clearanceId: "", transactionId: "0.0.4242@1796412000.1" }).success);
  assert.ok(!schema.safeParse({ transactionId: "0.0.4242@1796412000.1" }).success);
});

test("toxicity_quote schema: pair optional, validated when given", () => {
  const schema = getToxicityQuoteParameters();
  assert.ok(schema.safeParse({}).success);
  assert.ok(schema.safeParse({ pair: "HBAR-USDC" }).success);
  assert.ok(!schema.safeParse({ pair: "HBAR/USDC; drop" }).success);
});

test("invalid params come back as a structured tool error, not a throw", async () => {
  const tool = createParityPlugin({ gatewayUrl: GATEWAY }).tools(context).find((t) => t.method === PARITY_CLAIM_GUARANTEE_TOOL)!;
  const out = await tool.execute({} as never, context, { clearanceId: "clr_1", transactionId: "nope" });
  assert.equal(out.raw.status, "ERROR");
  assert.equal(out.raw.code, "INVALID_PARAMS");
  assert.match(out.humanMessage, /transactionId/);
});
