import type { FeeCategory, FeeQuote, RasStatus } from "./pricing";

/** paid = captured by Razorpay; settled = paid out to our bank account. */
export type PaymentStatus = "unpaid" | "paid" | "settled";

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

export type CreateOrderResponse = {
  keyId: string;
  orderId: string;
  /** Paise. */
  amount: number;
  currency: "INR";
  quote: FeeQuote;
};
