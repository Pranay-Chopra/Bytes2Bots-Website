import { isSafeDocId, jsonNoStore } from "@/lib/auth/security";
import { getSession } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import type { ProblemDoc } from "@/lib/submissions/types";
import { toPublicProblem } from "@/lib/submissions/validation";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session) return jsonNoStore({ error: "Unauthorized." }, { status: 401 });

  const { id } = await context.params;
  if (!isSafeDocId(id)) {
    return jsonNoStore({ error: "Invalid problem ID." }, { status: 400 });
  }

  const snap = await getAdminDb().collection("problems").doc(id).get();
  if (!snap.exists)
    return jsonNoStore({ error: "Not found." }, { status: 404 });

  const problem = { id: snap.id, ...(snap.data() as Omit<ProblemDoc, "id">) };
  const isAdmin =
    session.role === "problem_admin" || session.role === "super_admin";
  if (!problem.isPublished && !isAdmin) {
    return jsonNoStore({ error: "Not found." }, { status: 404 });
  }

  return jsonNoStore({ problem: isAdmin ? problem : toPublicProblem(problem) });
}
