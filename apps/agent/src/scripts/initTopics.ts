import { Client, PrivateKey, TopicCreateTransaction } from "@hiero-ledger/sdk";

function parseKey(raw: string): PrivateKey {
  const trimmed = raw.trim();
  if (trimmed.startsWith("0x") || /^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return PrivateKey.fromStringECDSA(trimmed.replace(/^0x/, ""));
  }
  return PrivateKey.fromStringDer(trimmed);
}

async function main(): Promise<void> {
  const operatorId = process.env.HEDERA_OPERATOR_ID;
  const operatorKey = process.env.HEDERA_OPERATOR_KEY;
  const network = process.env.HEDERA_NETWORK === "testnet" ? "testnet" : "mainnet";

  if (!operatorId || !operatorKey || operatorId === "0.0.xxxxx") {
    console.error("Set HEDERA_OPERATOR_ID and HEDERA_OPERATOR_KEY before creating HCS topics.");
    process.exit(1);
  }

  const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
  client.setOperator(operatorId, parseKey(operatorKey));

  const create = async (memo: string): Promise<string> => {
    const tx = await new TopicCreateTransaction().setTopicMemo(memo).execute(client);
    const receipt = await tx.getReceipt(client);
    return receipt.topicId!.toString();
  };

  const decisionTopic = await create("Parity Decision Audit Trail (parity.decision.v1)");
  const pnlTopic = await create("Parity Unit Economics Ledger (parity.pnl.v1, clearance, refund)");
  const trackTopic = await create("Parity Verifiable Track Record (parity.prediction.v1, parity.score.v1)");

  console.log(`HCS_DECISION_TOPIC_ID=${decisionTopic}`);
  console.log(`HCS_PNL_TOPIC_ID=${pnlTopic}`);
  console.log(`HCS_TRACK_TOPIC_ID=${trackTopic}`);
  console.log(`NEXT_PUBLIC_HCS_DECISION_TOPIC_ID=${decisionTopic}`);
  console.log(`NEXT_PUBLIC_HCS_PNL_TOPIC_ID=${pnlTopic}`);
  console.log(`NEXT_PUBLIC_HCS_TRACK_TOPIC_ID=${trackTopic}`);
  client.close();
}

main().catch((err) => {
  console.error("[parity-init-topics] error:", err);
  process.exit(1);
});
