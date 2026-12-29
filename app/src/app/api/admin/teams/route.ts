import { listTeams } from "@/lib/admin/queries";
import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import { requestPayment } from "@/lib/payments/emails";
import { quoteFee } from "@/lib/payments/pricing";
import { createAccounts, deleteAccounts } from "@/lib/registration/accounts";
import { RegistrationError, writeTeam } from "@/lib/registration/team";
import { validateRegistration } from "@/lib/registration/validate";

export async function GET() {
  const auth = await requireRole(["super_admin", "user_admin"]);
  if (!auth.session) return auth.response;

  try {
    const teams = await listTeams();
    return jsonNoStore({ teams });
  } catch (err) {
    console.error("[admin/teams] Error:", err);
    return jsonNoStore({ error: "Failed to load teams." }, { status: 500 });
  }
}

/** Adds a team by hand, as paid offline or waived, or to pay online. */
async function addTeam(body: unknown, addedBy: string | null) {
  const parsed = validateRegistration(body);
  if (!parsed.ok) {
    throw new RegistrationError(parsed.error, 400, parsed.fieldErrors);
  }
  const fee = (body as { fee?: unknown }).fee;
  if (fee !== "offline" && fee !== "online") {
    throw new RegistrationError("Choose how the team fee is handled.", 400);
  }

  const { teamName, college, difficulty, allRasMembers, members } = parsed.data;
  const allGirls = members.every((m) => m.gender === "female");
  // The admin adding the team has checked the memberships themselves.
  const rasStatus = allRasMembers ? "verified" : "none";
  const { amount, category } = quoteFee({ allGirls, rasStatus }, Date.now());

  const accounts = await createAccounts(members);
  try {
    return await getAdminDb().runTransaction((tx) =>
      writeTeam(
        tx,
        { name: teamName, college, difficulty, allGirls, members: accounts },
        {
          addedBy,
          rasStatus,
          ...(fee === "offline"
            ? { payment: { status: "offline", amount, category } }
            : { payLater: true }),
        },
      ),
    );
  } catch (err) {
    await deleteAccounts(accounts.map((a) => a.authUid));
    throw err;
  }
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }
  const auth = await requireRole(["super_admin", "user_admin"]);
  if (!auth.session) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    fee?: unknown;
  } | null;
  try {
    const { team } = await addTeam(body, auth.session.email);
    const emailSent =
      body?.fee === "online" ? await requestPayment(team.id, request) : null;
    return jsonNoStore({ team, emailSent }, { status: 201 });
  } catch (err) {
    if (err instanceof RegistrationError) {
      return jsonNoStore(
        { error: err.message, fieldErrors: err.fieldErrors },
        { status: err.status },
      );
    }
    console.error("[admin/teams/add] Error:", err);
    return jsonNoStore({ error: "Failed to add team." }, { status: 500 });
  }
}
