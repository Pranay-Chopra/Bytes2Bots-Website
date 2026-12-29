import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { getAdminDb } from "@/lib/firebase/admin";
import { quoteFee } from "@/lib/payments/pricing";
import { createRegistrationCheckout } from "@/lib/payments/store";
import { createAccounts, deleteAccounts } from "@/lib/registration/accounts";
import {
  RegistrationError,
  TEAM_TAKEN_MSG,
  teamNameRef,
  writeTeam,
} from "@/lib/registration/team";
import type { RegisterResponse } from "@/lib/registration/types";
import { validateRegistration } from "@/lib/registration/validate";

/**
 * Teams register by paying: this returns a checkout, and the team is created
 * once Razorpay confirms the payment. Teams on the IEEE RAS rate are created
 * straight away instead, and pay on /payment after an admin approves them.
 */
async function register(body: unknown): Promise<RegisterResponse> {
  const parsed = validateRegistration(body);
  if (!parsed.ok) {
    throw new RegistrationError(parsed.error, 400, parsed.fieldErrors);
  }
  const { teamName, college, difficulty, allRasMembers, members } = parsed.data;
  if ((await teamNameRef(teamName).get()).exists) {
    throw new RegistrationError(TEAM_TAKEN_MSG, 409, {
      teamName: TEAM_TAKEN_MSG,
    });
  }

  const allGirls = members.every((m) => m.gender === "female");
  const fee = quoteFee(
    { allGirls, rasStatus: allRasMembers ? "pending" : "none" },
    Date.now(),
  );

  const accounts = await createAccounts(members);
  const team = {
    name: teamName,
    college,
    difficulty,
    allGirls,
    members: accounts,
  };
  try {
    if (!fee.needsRasReview) {
      return { checkout: await createRegistrationCheckout(team, fee) };
    }
    const registered = await getAdminDb().runTransaction((tx) =>
      writeTeam(tx, team, { rasStatus: "pending" }),
    );
    return { registered, fee };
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    return jsonNoStore({ ...(await register(body)) }, { status: 201 });
  } catch (err) {
    if (err instanceof RegistrationError) {
      return jsonNoStore(
        { error: err.message, fieldErrors: err.fieldErrors },
        { status: err.status },
      );
    }
    console.error("[register] Error:", err);
    return jsonNoStore(
      { error: "Registration is unavailable right now. Please try again." },
      { status: 500 },
    );
  }
}
