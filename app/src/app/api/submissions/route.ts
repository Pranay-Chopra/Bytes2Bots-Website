import type { DocumentSnapshot } from "firebase-admin/firestore";
import {
  isJsonRequest,
  isSafeDocId,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  SubmissionError,
  enqueueInlineSubmission,
  enqueueUploadedSubmission,
} from "@/lib/submissions/queue";
import {
  deleteStorageObjects,
  headStorageObjectSize,
} from "@/lib/submissions/s3";
import { sanitizeFilename } from "@/lib/submissions/validation";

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
    if (body.submissionId !== undefined) {
      const subId = String(body.submissionId);
      if (!isSafeDocId(subId)) {
        return jsonNoStore(
          { error: "Invalid submission ID." },
          { status: 400 },
        );
      }

      const snap = await getAdminDb()
        .collection("submissions")
        .doc(subId)
        .get();
      if (!snap.exists) {
        return jsonNoStore({ error: "Submission not found." }, { status: 404 });
      }
      const data = snap.data() ?? {};
      if (data.teamId !== teamId) {
        return jsonNoStore({ error: "Forbidden." }, { status: 403 });
      }
      const storagePath =
        typeof data.storagePath === "string" ? data.storagePath : null;
      if (!storagePath) {
        return jsonNoStore(
          { error: "No upload path attached." },
          { status: 400 },
        );
      }

      const actualBytes = await headStorageObjectSize(storagePath);
      if (actualBytes === null) {
        return jsonNoStore(
          { error: "Uploaded file not found in storage." },
          { status: 400 },
        );
      }

      try {
        const queued = await enqueueUploadedSubmission({
          submissionId: subId,
          teamId,
          actualBytes,
        });
        return jsonNoStore(
          { id: queued.id, status: queued.status },
          { status: 201 },
        );
      } catch (err) {
        if (err instanceof SubmissionError && err.code === "BAD_FILE_SIZE") {
          await deleteStorageObjects([storagePath]).catch(() => {});
        }
        throw err;
      }
    }

    const problemId = String(body.problemId ?? "");
    const code = String(body.code ?? "");
    const { safeName, ext } = sanitizeFilename(
      String(body.filename ?? "solution.py"),
    );
    const queued = await enqueueInlineSubmission({
      teamId,
      problemId,
      filename: safeName,
      ext,
      code,
    });
    return jsonNoStore(
      { id: queued.id, status: queued.status },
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

const MAX_POLL_IDS = 10;

/**
 * Lists the team's recent submissions. Pass `?ids=a,b` to read only those
 * documents, so waiting for a result doesn't re-read the whole list.
 */
export async function GET(req: Request) {
  const auth = await requireRole(["participant"]);
  if (auth.response) return auth.response;
  const teamId = auth.session.teamId;
  if (!teamId) {
    return jsonNoStore({ submissions: [] });
  }

  const collection = getAdminDb().collection("submissions");
  const idsParam = new URL(req.url).searchParams.get("ids");
  let docs: DocumentSnapshot[];
  if (idsParam !== null) {
    const ids = [...new Set(idsParam.split(","))];
    if (ids.length > MAX_POLL_IDS || !ids.every(isSafeDocId)) {
      return jsonNoStore({ error: "Invalid submission IDs." }, { status: 400 });
    }
    const snaps = await getAdminDb().getAll(
      ...ids.map((id) => collection.doc(id)),
    );
    docs = snaps.filter((s) => s.exists && s.data()?.teamId === teamId);
  } else {
    const snap = await collection
      .where("teamId", "==", teamId)
      .orderBy("submittedAt", "desc")
      .limit(50)
      .get();
    docs = snap.docs;
  }

  const submissions = docs.map((doc) => {
    const d = doc.data() ?? {};
    return {
      id: doc.id,
      problemId: d.problemId,
      track: d.track,
      filename: d.filename,
      status: d.status,
      score: d.manualOverrideScore ?? d.score ?? null,
      resultSummary: d.resultSummary ?? null,
      errorMessage: d.errorMessage ?? null,
      submittedAt: d.submittedAt?.toDate?.()?.toISOString() ?? null,
      finishedAt: d.finishedAt?.toDate?.()?.toISOString() ?? null,
    };
  });

  return jsonNoStore({ submissions });
}
