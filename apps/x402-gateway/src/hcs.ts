import {
  AccountId,
  Client,
  Hbar,
  HbarUnit,
  PrivateKey,
  TokenId,
  TopicMessageSubmitTransaction,
  WebClient,
  TransferTransaction,
} from "@hiero-ledger/sdk";
import type { LedgerEntry } from "@parity/quant-kernel";

export function parsePrivateKey(raw: string): PrivateKey {
  const trimmed = raw.trim();
  if (trimmed.startsWith("0x") || /^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return PrivateKey.fromStringECDSA(trimmed.replace(/^0x/, ""));
  }
  return PrivateKey.fromStringDer(trimmed);
}

export interface SubmitResult {
  transactionId: string;
  sequenceNumber?: string;
  feeHbar: number;
}

/**
 * Thin wrapper over the Hiero SDK for the gateway's own on-chain actions: HCS publishing
 * (with the actual network fee read back from the record) and guarantee refunds.
 */
export class HcsPublisher {
  private readonly client: Client | null;
  readonly operatorId?: string;

  constructor(network: string, operatorId?: string, operatorKey?: string) {
    this.operatorId = operatorId;
    if (!operatorId || !operatorKey || operatorId === "0.0.xxxxx") {
      this.client = null;
      return;
    }
    const testnet = network.includes("testnet");
    // HEDERA_TRANSPORT=web: gRPC-web over HTTPS :443, for networks that filter the node ports (see apps/agent/src/hederaClient.ts).
    const client =
      process.env.HEDERA_TRANSPORT?.trim().toLowerCase() === "web"
        ? ((testnet ? WebClient.forTestnet() : WebClient.forMainnet()) as unknown as Client)
        : testnet
          ? Client.forTestnet()
          : Client.forMainnet();
    client.setOperator(operatorId, parsePrivateKey(operatorKey));
    this.client = client;
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  async publish(topicId: string | undefined, payload: object): Promise<SubmitResult | null> {
    if (!this.client || !topicId) return null;
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(topicId)
      .setMessage(JSON.stringify(payload))
      .execute(this.client);
    const record = await tx.getRecord(this.client);
    return {
      transactionId: tx.transactionId.toString(),
      sequenceNumber: record.receipt.topicSequenceNumber?.toString(),
      feeHbar: record.transactionFee.to(HbarUnit.Hbar).toNumber(),
    };
  }

  async publishLedgerEntry(topicId: string | undefined, entry: LedgerEntry): Promise<SubmitResult | null> {
    return this.publish(topicId, { schema: "parity.pnl.v1", ...entry });
  }

  /** Refunds `amountAtomic` of `asset` ("0.0.0" = HBAR tinybars, otherwise an HTS token) to `to`. */
  async refund(to: string, asset: string, amountAtomic: string, memo: string): Promise<SubmitResult> {
    if (!this.client || !this.operatorId) throw new Error("Hedera operator not configured; cannot refund");
    const amount = BigInt(amountAtomic);
    if (amount <= 0n) throw new Error("Refund amount must be positive");
    const tx = new TransferTransaction().setTransactionMemo(memo.slice(0, 100));
    if (asset === "0.0.0") {
      tx.addHbarTransfer(this.operatorId, Hbar.fromTinybars((-amount).toString()));
      tx.addHbarTransfer(to, Hbar.fromTinybars(amount.toString()));
    } else {
      const token = TokenId.fromString(asset);
      tx.addTokenTransfer(token, AccountId.fromString(this.operatorId), -Number(amount));
      tx.addTokenTransfer(token, AccountId.fromString(to), Number(amount));
    }
    const response = await tx.execute(this.client);
    const record = await response.getRecord(this.client);
    return {
      transactionId: response.transactionId.toString(),
      feeHbar: record.transactionFee.to(HbarUnit.Hbar).toNumber(),
    };
  }
}
