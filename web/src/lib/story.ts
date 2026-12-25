import type { StatusResponse, TxSummary } from "@unhash/shared";
import type { Dict, Lang } from "./i18n";
import { formatAgo } from "./format";

export type Kind = "move" | "use" | "create" | "fail";
export type SentenceKey = Exclude<keyof Dict["tell"], "aContract">;

/** Contract names by address in lower case; `null` is a contract without a name. */
export type ContractNames = ReadonlyMap<string, string | null>;

type Told = Pick<TxSummary, "to" | "valueWei" | "status">;

export function kindOf(tx: Told, contracts: ContractNames): Kind {
  if (tx.status === "reverted") return "fail";
  if (tx.to === null) return "create";
  return contracts.has(tx.to.toLowerCase()) ? "use" : "move";
}

/** Which sentence tells this transaction. Only says what the data proves. */
export function sentenceFor(tx: Told, contracts: ContractNames): SentenceKey {
  const paid = BigInt(tx.valueWei) > 0n;
  const base =
    tx.to === null ? "create" : contracts.has(tx.to.toLowerCase()) ? (paid ? "pay" : "use") : paid ? "move" : "call";
  return tx.status === "reverted" ? `${base}Fail` : base;
}

export const SAMPLE_NETWORK = "Sample data";
const STOPPED_AFTER_MS = 60_000;

/** What the site may claim about its data. Being connected to the server doesn't make the data recent. */
export function freshness(
  connection: "connecting" | "open" | "offline",
  status: StatusResponse | undefined,
  t: Dict,
  lang: Lang,
  now = Date.now(),
): { tone: "good" | "wait" | "bad"; text: string } {
  if (connection === "offline") return { tone: "bad", text: t.state.offline };
  if (connection === "connecting" || status === undefined) return { tone: "wait", text: t.state.connecting };
  if (status.chain.networkName === SAMPLE_NETWORK) return { tone: "wait", text: t.state.sample };
  if (status.lastSyncAt === null || status.indexedHead === null) return { tone: "wait", text: t.state.waiting };
  if (now - new Date(status.lastSyncAt).getTime() > STOPPED_AFTER_MS) {
    return { tone: "bad", text: t.state.stopped(formatAgo(status.lastSyncAt, lang, now)) };
  }
  if (status.lag !== null && status.lag > 0) return { tone: "wait", text: t.state.behind(status.lag) };
  return { tone: "good", text: t.state.current };
}
