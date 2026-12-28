import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import {
  SubmissionError,
  createAwaitingUpload,
  getProblemById,
} from "@/lib/submissions/queue";
import { createSignedUploadUrl } from "@/lib/submissions/s3";
import {
  HARD_MAX_FILE_BYTES,
  UPLOAD_URL_TTL_SEC,
  assertProblemWindowOpen,
  sanitizeFilename,
} from "@/lib/submissions/validation";

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(req)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }

  const auth = await requireRole(["participant"]);
  if (auth.response) return auth.response;
  const teamId = auth.session.teamId;
  if (!teamId) {
    return jsonNoStore(
      { error: "No team attached to this account." },
      { status: 403 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const problemId = String(body.problemId ?? "");
    const declaredBytes = Number(body.sizeBytes ?? 0);
    const { safeName, ext } = sanitizeFilename(String(body.filename ?? ""));

    const problem = await getProblemById(problemId);
    if (!problem) {
      return jsonNoStore({ error: "Problem not found." }, { status: 404 });
    }

    assertProblemWindowOpen(problem);

    if (!problem.inputModes.includes("file")) {
      return jsonNoStore(
        { error: "Problem does not accept file uploads." },
        { status: 400 },
      );
    }
    if (!problem.allowedExtensions.includes(ext)) {
      return jsonNoStore(
        { error: `Extension .${ext} not allowed.` },
        { status: 400 },
      );
    }

    const cap = Math.min(problem.maxFileBytes, HARD_MAX_FILE_BYTES);
    if (
      !Number.isFinite(declaredBytes) ||
      declaredBytes <= 0 ||
      declaredBytes > cap
    ) {
      return jsonNoStore(
        { error: `File must be between 1 and ${cap} bytes.` },
        { status: 400 },
      );
    }

    const { submissionId, storagePath } = await createAwaitingUpload({
      teamId,
      problem,
      safeName,
      ext,
      declaredBytes,
    });
    const signedUrl = await createSignedUploadUrl(
      storagePath,
      UPLOAD_URL_TTL_SEC,
    );

    return jsonNoStore(
      {
        submissionId,
        storagePath,
        signedUrl,
        method: "PUT",
        expiresInSec: UPLOAD_URL_TTL_SEC,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof SubmissionError) {
      return jsonNoStore({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : "Bad request.";
    return jsonNoStore({ error: msg }, { status: 400 });
  }
}
