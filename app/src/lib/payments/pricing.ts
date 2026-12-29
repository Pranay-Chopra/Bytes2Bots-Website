// Shared by the server (authoritative) and the registration form (preview).

export const RAS_STATUSES = [
  "none",
  "pending",
  "verified",
  "rejected",
] as const;
export type RasStatus = (typeof RAS_STATUSES)[number];

export type FeeCategory = "girls" | "early_bird" | "ras" | "base";

/** Team fee in rupees. */
export const FEES: Record<FeeCategory, number> = {
  girls: 700,
  early_bird: 600,
  ras: 800,
  base: 900,
};

export const FEE_LABELS: Record<FeeCategory, string> = {
  girls: "All-girls team",
  early_bird: "Early bird",
  ras: "IEEE RAS members",
  base: "Standard",
};

/** Early bird runs through the end of 10 January 2027, IST. */
export const EARLY_BIRD_ENDS_AT = Date.parse("2027-01-11T00:00:00+05:30");

export type FeeQuote = {
  category: FeeCategory;
  /** Rupees. */
  amount: number;
  /** The RAS rate can't be paid until an admin verifies the memberships. */
  needsRasReview: boolean;
};

/** Precedence: early bird > girls > RAS > base. */
export function quoteFee(
  team: { allGirls: boolean; rasStatus: RasStatus },
  now: number,
): FeeQuote {
  let category: FeeCategory = "base";
  if (now < EARLY_BIRD_ENDS_AT) category = "early_bird";
  else if (team.allGirls) category = "girls";
  else if (team.rasStatus === "pending" || team.rasStatus === "verified") {
    category = "ras";
  }

  return {
    category,
    amount: FEES[category],
    needsRasReview: category === "ras" && team.rasStatus !== "verified",
  };
}
