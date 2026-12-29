import { CopyControl } from "@/components/CopyControl";
import { ghostBtn } from "@/components/styles";

const RAS_EMAIL = "ieeesbc.ras@lnmiit.ac.in";

type Props = { teamId: string; teamName: string; needsRasReview: boolean };

/** Opens a prefilled email. mailto links can't attach files, so the team does. */
export function RasProofEmail({ teamId, teamName, needsRasReview }: Props) {
  const subject = `Bytes2Bots: IEEE RAS verification for ${teamName} (${teamId})`;
  const body = [
    "Hello,",
    "",
    "Please verify our team's IEEE RAS memberships for Bytes2Bots.",
    "",
    `Team name: ${teamName}`,
    `Team ID: ${teamId}`,
    "",
    "We have attached a picture of each member's IEEE account showing their name, membership number and active RAS membership.",
    "",
    "Thank you,",
    teamName,
  ].join("\r\n");
  const href = `mailto:${RAS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div className="mt-6 border-t border-line pt-6">
      <h3 className="font-semibold">Verify your IEEE RAS memberships</h3>
      <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
        {!needsRasReview &&
          "You only need this if you pay after early bird ends. "}
        Email us a picture of each member&apos;s IEEE account. The message is
        written for you; attach the pictures before you send it.
      </p>
      <a href={href} className={`${ghostBtn} mt-4`}>
        Email account pictures
      </a>
      <p className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span className="break-all">{RAS_EMAIL}</span>
        <CopyControl value={RAS_EMAIL} />
      </p>
    </div>
  );
}
