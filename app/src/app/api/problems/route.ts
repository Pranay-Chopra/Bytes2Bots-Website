import { jsonNoStore } from "@/lib/auth/security";
import { getSession } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import type { ProblemDoc } from "@/lib/submissions/types";
import { toPublicProblem } from "@/lib/submissions/validation";

export async function GET() {
  const session = await getSession();
  if (!session) return jsonNoStore({ error: "Unauthorized." }, { status: 401 });

  const isAdmin =
    session.role === "problem_admin" || session.role === "super_admin";
  const db = getAdminDb();
  const query = isAdmin
    ? db.collection("problems")
    : db.collection("problems").where("isPublished", "==", true);

  const snap = await query.get();
  const problems = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ProblemDoc, "id">) }))
    .sort(
      (a, b) =>
        a.track.localeCompare(b.track) || a.title.localeCompare(b.title),
    )
    .map((p) => (isAdmin ? p : toPublicProblem(p)));

  return jsonNoStore({ problems });
}
