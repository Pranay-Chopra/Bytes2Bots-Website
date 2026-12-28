import {
  isJsonRequest,
  isSafeDocId,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import {
  SubmissionError,
  overrideSubmissionScore,
  requeueSubmission,
} from "@/lib/submissions/queue";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!verifySameOrigin(req)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(req)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }
  const auth = await requireRole(["super_admin", "problem_admin"]);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  if (!isSafeDocId(id)) {
    return jsonNoStore({ error: "Invalid submission ID." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    if (body.action === "rerun") {
      await requeueSubmission(id);
      return jsonNoStore({ ok: true, status: "queued" });
    }

    if (body.action === "override") {
      const score = Number(body.score);
      if (!Number.isFinite(score) || score < 0) {
        return jsonNoStore({ error: "Invalid score." }, { status: 400 });
      }
      await overrideSubmissionScore({
        submissionId: id,
        score,
        actorEmail: auth.session.email ?? auth.session.uid,
        note: String(body.note ?? ""),
      });
      return jsonNoStore({ ok: true, manualOverrideScore: score });
    }

    return jsonNoStore({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    if (err instanceof SubmissionError) {
      return jsonNoStore({ error: err.message }, { status: err.status });
    }
    return jsonNoStore(
      { error: "Failed to update submission." },
      { status: 500 },
    );
  }
}
