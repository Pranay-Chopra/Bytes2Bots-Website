import "server-only";
import { FieldValue, type DocumentData } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { writeTeam, type NewTeam } from "@/lib/registration/team";
import type { RegisteredTeam } from "@/lib/registration/types";
import { FEES, quoteFee, type FeeCategory, type FeeQuote } from "./pricing";
import { getRazorpay, getRazorpayKeyId } from "./razorpay";
import { isPaid, paysLater, readRasStatus } from "./status";
import type { Checkout, TeamPaymentInfo } from "./types";

// Firestore layout:
//   teams/{teamId}.payment   current payment state for the team
//   payments/{orderId}       one record per Razorpay order. For a new team it
//                            holds the `registration` until the order is paid.

/** An expected failure whose message is safe to show to the participant. */
export class PaymentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function quoteTeam(team: DocumentData): FeeQuote {
  return quoteFee(
    { allGirls: team.allGirls === true, rasStatus: readRasStatus(team) },
    Date.now(),
  );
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
  teamName: string;
  payment: TeamPaymentInfo;
} | null> {
  const snap = await getAdminDb().collection("teams").doc(teamId).get();
  const team = snap.data();
  if (!team || !paysLater(team)) return null;
  return {
    teamName: String(team.name ?? teamId),
    payment: toPaymentInfo(team),
  };
}

function assertPayable(team: DocumentData | undefined): FeeQuote {
  if (!team || !paysLater(team)) {
    throw new PaymentError("Your team has nothing to pay here.", 404);
  }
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

async function createOrder(
  quote: FeeQuote,
  receipt: string,
  notes: Record<string, string>,
): Promise<Checkout> {
  const order = await getRazorpay().orders.create({
    amount: quote.amount * 100,
    currency: "INR",
    receipt,
    notes: { ...notes, category: quote.category },
    payment: {
      capture: "automatic",
      capture_options: {
        automatic_expiry_period: 12,
        manual_expiry_period: 7200,
        refund_speed: "normal",
      },
    },
  });
  return toCheckout(order.id, quote);
}

function toCheckout(orderId: string, quote: FeeQuote): Checkout {
  return {
    keyId: getRazorpayKeyId(),
    orderId,
    amount: quote.amount * 100,
    currency: "INR",
    quote,
  };
}

/** Starts a new team's payment. The team is created when it's paid. */
export async function createRegistrationCheckout(
  team: NewTeam,
  quote: FeeQuote,
): Promise<Checkout> {
  const checkout = await createOrder(quote, `reg_${Date.now()}`, {
    teamName: team.name,
  });
  await getAdminDb()
    .collection("payments")
    .doc(checkout.orderId)
    .set({
      orderId: checkout.orderId,
      amount: quote.amount,
      category: quote.category,
      status: "created",
      createdAt: new Date().toISOString(),
      registration: team,
      registrationAuthUids: team.members.map((m) => m.authUid),
    });
  return checkout;
}

/**
 * Abandons the unpaid checkout holding this account so its emails can be used
 * again, and returns its accounts. Returns "paid" if money has come in for it,
 * or null if there's no such checkout.
 */
export async function releaseCheckout(
  authUid: string,
): Promise<string[] | "paid" | null> {
  const db = getAdminDb();
  const found = await db
    .collection("payments")
    .where("registrationAuthUids", "array-contains", authUid)
    .limit(1)
    .get();
  if (found.empty) return null;
  const { ref } = found.docs[0];

  const { items } = await getRazorpay().orders.fetchPayments(ref.id);
  const captured = items.find((p) => p.status === "captured");
  if (captured) {
    await markOrderPaid({
      orderId: ref.id,
      paymentId: captured.id,
      amountPaise: Number(captured.amount),
    });
    return "paid";
  }
  if (items.some((p) => p.status === "authorized")) return "paid";

  return db.runTransaction(async (tx) => {
    const order = (await tx.get(ref)).data();
    if (order?.status !== "created") return "paid";
    tx.update(ref, {
      status: "abandoned",
      registration: FieldValue.delete(),
      registrationAuthUids: FieldValue.delete(),
    });
    return order.registrationAuthUids as string[];
  });
}

export async function createTeamOrder(teamId: string): Promise<Checkout> {
  const db = getAdminDb();
  const teamRef = db.collection("teams").doc(teamId);
  const team = (await teamRef.get()).data();
  const quote = assertPayable(team);
  // Reusing the order means teammates can't each pay for the same team.
  const existing = reusableOrderId(team!, quote);
  if (existing) return toCheckout(existing, quote);

  const created = await createOrder(quote, teamId, { teamId });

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
    tx.set(db.collection("payments").doc(created.orderId), {
      orderId: created.orderId,
      teamId,
      amount: quote.amount,
      category: quote.category,
      status: "created",
      createdAt: now,
    });
    tx.update(teamRef, {
      payment: {
        status: "unpaid",
        orderId: created.orderId,
        amount: quote.amount,
        category: quote.category,
      },
    });
    return created.orderId;
  });
  return toCheckout(orderId, quote);
}

/**
 * Records a captured payment, creating the team if this was a registration.
 * Safe to call repeatedly. Returns null when the order isn't one of ours.
 */
export async function markOrderPaid(payment: {
  orderId: string;
  paymentId: string;
  amountPaise: number;
}): Promise<{ registered: RegisteredTeam | null } | null> {
  const db = getAdminDb();
  const orderRef = db.collection("payments").doc(payment.orderId);

  // Gone if the same people started registering again before this was paid.
  const uids = (await orderRef.get()).data()?.registrationAuthUids as
    string[] | undefined;
  const accountsExist =
    uids !== undefined &&
    (await getAdminAuth().getUsers(uids.map((uid) => ({ uid })))).notFound
      .length === 0;

  return db.runTransaction(async (tx) => {
    const order = (await tx.get(orderRef)).data();
    if (!order) return null;
    if (order.status !== "created" && order.status !== "abandoned") {
      return { registered: order.registered ?? null };
    }
    if (payment.amountPaise !== order.amount * 100) {
      throw new Error(
        `Amount mismatch on ${payment.orderId}: got ${payment.amountPaise} paise.`,
      );
    }

    const paid = {
      status: "paid",
      paymentId: payment.paymentId,
      paidAt: new Date().toISOString(),
    };
    const teamPayment = {
      ...paid,
      orderId: payment.orderId,
      amount: order.amount,
      category: order.category,
    };

    if (order.registration && accountsExist) {
      const registered = await writeTeam(
        tx,
        order.registration as NewTeam,
        { payment: teamPayment },
        { renameIfTaken: true },
      );
      tx.update(orderRef, {
        ...paid,
        teamId: registered.team.id,
        registered,
        registration: FieldValue.delete(),
        registrationAuthUids: FieldValue.delete(),
      });
      return { registered };
    }

    const teamRef = order.teamId
      ? db.collection("teams").doc(order.teamId)
      : null;
    const team = teamRef && (await tx.get(teamRef)).data();
    if (teamRef && team && !isPaid(team)) {
      tx.update(orderRef, paid);
      tx.update(teamRef, { payment: teamPayment });
      return { registered: null };
    }

    // The registration was abandoned, or the team already paid or was deleted.
    console.error(`[payments] ${payment.paymentId} needs a manual refund.`);
    tx.update(orderRef, {
      ...paid,
      needsRefund: true,
      registration: FieldValue.delete(),
      registrationAuthUids: FieldValue.delete(),
    });
    return { registered: null };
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
    if (order?.status !== "paid" || !order.teamId) return;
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

/** Opens /payment to an unpaid team that an admin is asking to pay. */
export async function openPaymentToTeam(
  teamId: string,
): Promise<{ name: string; rasVerified: boolean }> {
  const db = getAdminDb();
  const teamRef = db.collection("teams").doc(teamId);
  return db.runTransaction(async (tx) => {
    const team = (await tx.get(teamRef)).data();
    if (!team) throw new PaymentError("Team not found.", 404);
    if (isPaid(team)) {
      throw new PaymentError("This team has already paid.", 409);
    }
    if (quoteTeam(team).needsRasReview) {
      throw new PaymentError("Review this team's RAS claim first.", 409);
    }
    tx.update(teamRef, { payLater: true });
    return {
      name: String(team.name ?? teamId),
      rasVerified: readRasStatus(team) === "verified" && !team.addedBy,
    };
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
