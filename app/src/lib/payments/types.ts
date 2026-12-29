import type { FeeCategory, FeeQuote, RasStatus } from "./pricing";

/**
 * paid = captured by Razorpay; settled = paid out to our bank account;
 * offline = added by an admin who took or waived the fee outside the site.
 */
export type PaymentStatus = "unpaid" | "paid" | "settled" | "offline";

export type TeamPaymentInfo = {
  status: PaymentStatus;
  /** Fee charged, or the fee currently due while unpaid. Rupees. */
  amount: number;
  category: FeeCategory;
  needsRasReview: boolean;
  rasStatus: RasStatus;
  paymentId: string | null;
  confirmationSent: boolean;
};

/** What the browser needs to open Razorpay for an order. */
export type Checkout = {
  keyId: string;
  orderId: string;
  /** Paise. */
  amount: number;
  currency: "INR";
  quote: FeeQuote;
};
