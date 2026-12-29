import type { DocumentData } from "firebase-admin/firestore";
import { RAS_STATUSES, type RasStatus } from "./pricing";

export function readRasStatus(team: DocumentData): RasStatus {
  return RAS_STATUSES.find((s) => s === team.rasStatus) ?? "none";
}

export function isPaid(team: DocumentData): boolean {
  return ["paid", "settled", "offline"].includes(team.payment?.status);
}

/** Everyone else pays while registering, so has nothing to do on /payment. */
export function paysLater(team: DocumentData): boolean {
  return readRasStatus(team) !== "none" || team.payLater === true;
}

/** The team exists but still has to be approved or pay to be registered. */
export function isUnregistered(team: DocumentData): boolean {
  return paysLater(team) && !isPaid(team);
}
