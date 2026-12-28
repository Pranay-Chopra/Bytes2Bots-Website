import type { Query } from "firebase-admin/firestore";
import { jsonNoStore } from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import { clampFinite } from "@/lib/submissions/validation";

export async function GET(req: Request) {
  const auth = await requireRole(["super_admin", "problem_admin"]);
  if (auth.response) return auth.response;

  const url = new URL(req.url);
  const problemId = url.searchParams.get("problemId");
  const track = url.searchParams.get("track");
  const status = url.searchParams.get("status");
  const teamId = url.searchParams.get("teamId");
  const limit = Math.floor(
    clampFinite(url.searchParams.get("limit"), 50, 1, 200),
  );

  let q: Query = getAdminDb().collection("submissions");
  if (problemId) q = q.where("problemId", "==", problemId);
  else if (teamId) q = q.where("teamId", "==", teamId);
  else if (status) q = q.where("status", "==", status);
  else if (track) q = q.where("track", "==", track);

  const snap = await q.orderBy("submittedAt", "desc").limit(limit).get();
  const submissions = snap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      teamId: d.teamId,
      problemId: d.problemId,
      track: d.track,
      filename: d.filename,
      fileExt: d.fileExt,
      status: d.status,
      attempts: d.attempts ?? 0,
      workerId: d.workerId ?? null,
      score: d.score ?? null,
      manualOverrideScore: d.manualOverrideScore ?? null,
      resultSummary: d.resultSummary ?? null,
      errorMessage: d.errorMessage ?? null,
      submittedAt: d.submittedAt?.toDate?.()?.toISOString() ?? null,
      finishedAt: d.finishedAt?.toDate?.()?.toISOString() ?? null,
    };
  });

  return jsonNoStore({ submissions });
}
