export const PARITY_GET_AGENT_CARD_TOOL = "parity_get_agent_card";
export const PARITY_GET_TOXICITY_QUOTE_TOOL = "parity_get_toxicity_quote";
export const PARITY_CHECK_SWAP_SAFETY_TOOL = "parity_check_swap_safety";
export const PARITY_CLAIM_GUARANTEE_TOOL = "parity_claim_guarantee";

/** Tool `method` names, for `HederaAgentAPI.run(...)`, `Configuration.tools` filters and hook `relevantTools`. */
export const parityPluginToolNames = {
  GET_AGENT_CARD_TOOL: PARITY_GET_AGENT_CARD_TOOL,
  GET_TOXICITY_QUOTE_TOOL: PARITY_GET_TOXICITY_QUOTE_TOOL,
  CHECK_SWAP_SAFETY_TOOL: PARITY_CHECK_SWAP_SAFETY_TOOL,
  CLAIM_GUARANTEE_TOOL: PARITY_CLAIM_GUARANTEE_TOOL,
} as const;

export type ParityToolName = (typeof parityPluginToolNames)[keyof typeof parityPluginToolNames];

/** The two tools that spend USDC. */
export const PARITY_PAID_TOOLS: readonly ParityToolName[] = [PARITY_GET_TOXICITY_QUOTE_TOOL, PARITY_CHECK_SWAP_SAFETY_TOOL];
