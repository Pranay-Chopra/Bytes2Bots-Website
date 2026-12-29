import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";
import { sendMail } from "@/lib/mail";
import { openPaymentToTeam } from "./store";

export async function emailTeam(
  teamId: string,
  subject: string,
  lines: string[],
): Promise<void> {
  const users = await getAdminDb()
    .collection("users")
    .where("teamId", "==", teamId)
    .get();
  const to = users.docs
    .map((u) => String(u.data().email ?? ""))
    .filter(Boolean);
  if (to.length === 0) throw new Error(`Team ${teamId} has no email address.`);
  await sendMail({ to, subject, text: lines.join("\n") });
}

/**
 * Lets the team pay on /payment and emails them the link. Returns false if the
 * email couldn't be sent, so the admin can try again.
 */
export async function requestPayment(
  teamId: string,
  request: Request,
): Promise<boolean> {
  const { name, rasVerified } = await openPaymentToTeam(teamId);
  const origin = process.env.APP_URL?.trim() || request.url;
  try {
    await emailTeam(teamId, `Bytes2Bots: pay your team fee for ${name}`, [
      `Hi ${name},`,
      "",
      rasVerified
        ? "Your team's IEEE RAS memberships are verified and your team is approved for Bytes2Bots."
        : "Your team has been added to Bytes2Bots.",
      "",
      "To complete your registration, pay your team fee here:",
      new URL("/payment", origin).href,
      "",
      "Any member can log in with their email and password and pay for the whole team. You're not registered until the fee is paid.",
      "",
      `Team ID: ${teamId}`,
    ]);
    return true;
  } catch (err) {
    console.error("[payments] Payment request email failed:", teamId, err);
    return false;
  }
}
