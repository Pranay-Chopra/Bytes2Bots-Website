import "server-only";
import { createTransport } from "nodemailer";

export async function sendMail(message: {
  to: string[];
  subject: string;
  text: string;
}): Promise<void> {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.MAIL_FROM?.trim();
  if (!host || !from) {
    throw new Error("Missing SMTP_HOST or MAIL_FROM environment variable.");
  }
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim();

  await createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass: process.env.SMTP_PASS ?? "" } : undefined,
  }).sendMail({ from, ...message });
}
