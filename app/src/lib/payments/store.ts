import "server-only";
import type { DocumentData } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  FEES,
  quoteFee,
  RAS_STATUSES,
  type FeeCategory,
  type FeeQuote,
  type RasStatus,
} from "./pricing";
import { getRazorpay, getRazorpayKeyId } from "./razorpay";
import type { CreateOrderResponse, TeamPaymentInfo } from "./types";

// Firestore layout:
//   teams/{teamId}.payment   current payment state for the team
//   payments/{orderId}       one record per Razorpay order

/** An expected failure whose message is safe to show to the participant. */
export class PaymentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function readRasStatus(team: DocumentData): RasStatus {
  return RAS_STATUSES.find((s) => s === team.rasStatus) ?? "none";
}

function quoteTeam(team: DocumentData): FeeQuote {
  return quoteFee(
    { allGirls: team.allGirls === true, rasStatus: readRasStatus(team) },
    Date.now(),
  );
}

function isPaid(team: DocumentData): boolean {
  return team.payment?.status === "paid" || team.payment?.status === "settled";
}

export function toPaymentInfo(team: DocumentData): TeamPaymentInfo {
  const rasStatus = readRasStatus(team);
  if (!isPaid(team)) {
    return {
      status: "unpaid",
      ...quoteTeam(team),
      rasStatus,
      paymentId: null,
      confirmationSent: false,
    };
  }
  const p = team.payment;
  return {
    status: p.status,
    amount: p.amount,
    category: p.category in FEES ? (p.category as FeeCategory) : "base",
    needsRasReview: false,
    rasStatus,
    paymentId: typeof p.paymentId === "string" ? p.paymentId : null,
    confirmationSent: typeof p.confirmationSentAt === "string",
  };
}

export async function getTeamPayment(teamId: string): Promise<{
  teamId: string;
  teamName: string;
  payment: TeamPaymentInfo;
} | null> {
  const snap = await getAdminDb().collection("teams").doc(teamId).get();
  const team = snap.data();
  if (!team) return null;
  return {
    teamId,
    teamName: String(team.name ?? teamId),
    payment: toPaymentInfo(team),
  };
}

function assertPayable(team: DocumentData | undefined): FeeQuote {
  if (!team) throw new PaymentError("Team not found.", 404);
  if (isPaid(team)) {
    throw new PaymentError("Your team has already paid.", 409);
  }
  const quote = quoteTeam(team);
  if (quote.needsRasReview) {
    throw new PaymentError(
      "Your IEEE RAS memberships are still being verified.",
      409,
    );
  }
  return quote;
}

/** The open order can be reused only while the fee hasn't changed. */
function reusableOrderId(team: DocumentData, quote: FeeQuote): string | null {
  const p = team.payment;
  return typeof p?.orderId === "string" &&
    p.amount === quote.amount &&
    p.category === quote.category
    ? p.orderId
    : null;
}

export async function createTeamOrder(
  teamId: string,
): Promise<CreateOrderResponse> {
  const db = getAdminDb();
  const teamRef = db.collection("teams").doc(teamId);
  const team = (await teamRef.get()).data();
  const quote = assertPayable(team);
  const respond = (orderId: string): CreateOrderResponse => ({
    keyId: getRazorpayKeyId(),
    orderId,
    amount: quote.amount * 100,
    currency: "INR",
    quote,
  });

  // Reusing the order means teammates can't each pay for the same team.
  const existing = reusableOrderId(team!, quote);
  if (existing) return respond(existing);

  const order = await getRazorpay().orders.create({
    amount: quote.amount * 100,
    currency: "INR",
    receipt: teamId,
    notes: { teamId, category: quote.category },
    payment: {
      capture: "automatic",
      capture_options: {
        automatic_expiry_period: 12,
        manual_expiry_period: 7200,
        refund_speed: "normal",
      },
    },
  });

  const orderId = await db.runTransaction(async (tx) => {
    const current = (await tx.get(teamRef)).data();
    const currentQuote = assertPayable(current);
    if (
      currentQuote.amount !== quote.amount ||
      currentQuote.category !== quote.category
    ) {
      throw new PaymentError("Your team fee just changed. Try again.", 409);
    }
    // A teammate got here first: use their order and leave ours unpaid.
    const winner = reusableOrderId(current!, quote);
    if (winner) return winner;

    const now = new Date().toISOString();
    tx.set(db.collection("payments").doc(order.id), {
      orderId: order.id,
      teamId,
      amount: quote.amount,
      category: quote.category,
      status: "created",
      createdAt: now,
    });
    tx.update(teamRef, {
      payment: {
        status: "unpaid",
        orderId: order.id,
        amount: quote.amount,
        category: quote.category,
      },
    });
    return order.id;
  });
  return respond(orderId);
}

export async function orderBelongsToTeam(
  orderId: string,
  teamId: string,
): Promise<boolean> {
  const snap = await getAdminDb().collection("payments").doc(orderId).get();
  return snap.data()?.teamId === teamId;
}

/**
 * Records a captured payment. Safe to call repeatedly.
 * Returns false when the order isn't one of ours.
 */
export async function markOrderPaid(payment: {
  orderId: string;
  paymentId: string;
  amountPaise: number;
}): Promise<boolean> {
  const db = getAdminDb();
  const orderRef = db.collection("payments").doc(payment.orderId);

  return db.runTransaction(async (tx) => {
    const order = (await tx.get(orderRef)).data();
    if (!order) return false;
    if (order.status !== "created") return true;
    if (payment.amountPaise !== order.amount * 100) {
      throw new Error(
        `Amount mismatch on ${payment.orderId}: got ${payment.amountPaise} paise.`,
      );
    }

    const teamRef = db.collection("teams").doc(order.teamId);
    const team = (await tx.get(teamRef)).data();
    const now = new Date().toISOString();
    // Possible when the fee changed while an older checkout was still open.
    const duplicate = team !== undefined && isPaid(team);
    if (!team || duplicate) {
      console.error(
        `[payments] ${payment.paymentId} needs a manual refund: team ${order.teamId} ${team ? "had already paid" : "no longer exists"}.`,
      );
    }

    tx.update(orderRef, {
      status: "paid",
      paymentId: payment.paymentId,
      paidAt: now,
      needsRefund: !team || duplicate,
    });
    if (team && !duplicate) {
      tx.update(teamRef, {
        payment: {
          status: "paid",
          orderId: payment.orderId,
          paymentId: payment.paymentId,
          amount: order.amount,
          category: order.category,
          paidAt: now,
        },
      });
    }
    return true;
  });
}

/** Records that a paid order's money was paid out to our bank account. */
export async function markOrderSettled(
  orderId: string,
  settlement: { id: string; utr: string | null },
): Promise<void> {
  const db = getAdminDb();
  const orderRef = db.collection("payments").doc(orderId);

  await db.runTransaction(async (tx) => {
    const order = (await tx.get(orderRef)).data();
    if (order?.status !== "paid") return;
    const teamRef = db.collection("teams").doc(order.teamId);
    const team = (await tx.get(teamRef)).data();
    const settled = {
      status: "settled",
      settlementId: settlement.id,
      utr: settlement.utr,
      settledAt: new Date().toISOString(),
    };

    tx.update(orderRef, settled);
    if (team?.payment?.orderId === orderId) {
      tx.update(teamRef, { payment: { ...team.payment, ...settled } });
    }
  });
}

/** Records an admin's decision on a team's IEEE RAS claim. */
export async function reviewRas(
  teamId: string,
  status: "verified" | "rejected",
  reviewer: string | null,
): Promise<TeamPaymentInfo> {
  const db = getAdminDb();
  const teamRef = db.collection("teams").doc(teamId);

  return db.runTransaction(async (tx) => {
    const team = (await tx.get(teamRef)).data();
    if (!team) throw new PaymentError("Team not found.", 404);
    if (readRasStatus(team) === "none") {
      throw new PaymentError(
        "This team didn't claim IEEE RAS membership.",
        409,
      );
    }
    if (isPaid(team)) {
      throw new PaymentError("This team has already paid.", 409);
    }
    tx.update(teamRef, {
      rasStatus: status,
      rasReviewedBy: reviewer,
      rasReviewedAt: new Date().toISOString(),
    });
    return toPaymentInfo({ ...team, rasStatus: status });
  });
}
