import "server-only";
import type { Settlements } from "razorpay/dist/types/settlements";
import { getAdminDb } from "@/lib/firebase/admin";
import { sendMail } from "@/lib/mail";
import { getRazorpay } from "./razorpay";
import { markOrderPaid, markOrderSettled } from "./store";

const PAGE_SIZE = 1000;
const CLAIM_MS = 2 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Settlement = {
  id: string;
  utr: string | null;
  /** Unix seconds. */
  createdAt: number;
};

/** Payments in a settlement. The webhook itself doesn't list them. */
async function fetchSettledPayments(settlement: Settlement) {
  const razorpay = getRazorpay();
  const start = settlement.createdAt * 1000;
  // The report is filed by the day the settlement landed, which can be the day
  // after it was created. A retried webhook may arrive later still.
  for (const ms of [start, start + DAY_MS]) {
    const date = new Date(ms + IST_OFFSET_MS);
    const matches: Settlements.RazorpaySettlementRecon[] = [];
    for (let skip = 0; ; skip += PAGE_SIZE) {
      const report = await razorpay.settlements.reports({
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        day: date.getUTCDate(),
        count: PAGE_SIZE,
        skip,
      });
      // The SDK types this as a single item, but the API returns a collection.
      const { items } = report as unknown as {
        items: Settlements.RazorpaySettlementRecon[];
      };
      matches.push(...items.filter((i) => i.settlement_id === settlement.id));
      if (items.length < PAGE_SIZE) break;
    }
    if (matches.length > 0) {
      return matches.filter((i) => i.type === "payment" && i.order_id);
    }
  }
  // Throwing makes Razorpay redeliver the event, by when the report is ready.
  throw new Error(`Settlement ${settlement.id} isn't in the recon report yet.`);
}

async function sendConfirmation(teamId: string): Promise<void> {
  const db = getAdminDb();
  const teamRef = db.collection("teams").doc(teamId);

  // Claim first so overlapping webhook deliveries don't send twice.
  const team = await db.runTransaction(async (tx) => {
    const data = (await tx.get(teamRef)).data();
    if (data?.payment?.status !== "settled") return null;
    if (data.payment.confirmationSentAt) return null;
    const claimedAt = Date.parse(data.payment.confirmationClaimedAt ?? "");
    if (Date.now() - claimedAt < CLAIM_MS) return null;
    tx.update(teamRef, {
      "payment.confirmationClaimedAt": new Date().toISOString(),
    });
    return data;
  });
  if (!team) return;

  try {
    const users = await db
      .collection("users")
      .where("teamId", "==", teamId)
      .get();
    const to = users.docs
      .map((u) => String(u.data().email ?? ""))
      .filter(Boolean);
    if (to.length === 0)
      throw new Error(`Team ${teamId} has no email address.`);

    await sendMail({
      to,
      subject: `Bytes2Bots: payment confirmed for ${team.name}`,
      text: [
        `Hi ${team.name},`,
        "",
        `We've received your Bytes2Bots registration fee of ₹${team.payment.amount}. Your team's registration is confirmed.`,
        "",
        `Team ID: ${teamId}`,
        `Payment ID: ${team.payment.paymentId}`,
        "",
        "Keep this email for your records.",
      ].join("\n"),
    });
  } catch (err) {
    await teamRef.update({ "payment.confirmationClaimedAt": null });
    throw err;
  }
  await teamRef.update({
    "payment.confirmationSentAt": new Date().toISOString(),
  });
}

/** Handles `settlement.processed`. Safe to run again after a partial failure. */
export async function processSettlement(settlement: Settlement): Promise<void> {
  for (const item of await fetchSettledPayments(settlement)) {
    // Covers a missed payment.captured event; false means it isn't our order.
    const ours = await markOrderPaid({
      orderId: item.order_id!,
      paymentId: item.entity_id,
      amountPaise: Number(item.amount),
    });
    if (!ours) continue;

    const payment = await getRazorpay().payments.fetch(item.entity_id);
    if (payment.status === "refunded") continue;
    await markOrderSettled(item.order_id!, settlement);
  }

  // Every settled team still waiting, including any an earlier run failed on.
  const settled = await getAdminDb()
    .collection("teams")
    .where("payment.status", "==", "settled")
    .get();
  const waiting = settled.docs.filter(
    (t) => !t.data().payment.confirmationSentAt,
  );
  const results = await Promise.allSettled(
    waiting.map((t) => sendConfirmation(t.id)),
  );
  const failures = results.filter((r) => r.status === "rejected");
  if (failures.length > 0) {
    throw new AggregateError(
      failures.map((f) => f.reason),
      `${failures.length} confirmation email(s) failed.`,
    );
  }
}
