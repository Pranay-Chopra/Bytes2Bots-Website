import "server-only";
import crypto from "crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { isSafeDocId } from "@/lib/auth/security";
import { getAdminDb } from "@/lib/firebase/admin";
import type {
  ProblemDoc,
  SubmissionInputMode,
  SubmissionStatus,
  Track,
} from "./types";
import {
  DEFAULT_COOLDOWN_SEC,
  HARD_MAX_FILE_BYTES,
  UPLOAD_URL_TTL_SEC,
  assertProblemWindowOpen,
} from "./validation";

export type SubmissionErrorCode =
  | "BAD_REQUEST"
  | "BAD_FILE_SIZE"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "GONE"
  | "RATE_LIMIT";

export class SubmissionError extends Error {
  readonly status: number;
  readonly code: SubmissionErrorCode;

  constructor(code: SubmissionErrorCode, message: string) {
    super(message);
    this.code = code;
    switch (code) {
      case "FORBIDDEN":
        this.status = 403;
        break;
      case "NOT_FOUND":
        this.status = 404;
        break;
      case "CONFLICT":
        this.status = 409;
        break;
      case "GONE":
        this.status = 410;
        break;
      case "RATE_LIMIT":
        this.status = 429;
        break;
      default:
        this.status = 400;
    }
  }
}

export interface StoredSubmissionDoc {
  id: string;
  teamId: string;
  problemId: string;
  track: Track;
  inputMode: SubmissionInputMode;
  filename: string;
  fileExt: string;
  storagePath: string | null;
  inlineCode: string | null;
  declaredBytes: number;
  status: SubmissionStatus;
  attempts: number;
  maxAttempts: number;
  workerId: string | null;
  leaseExpiresAt: Timestamp | null;
  uploadExpiresAt: Timestamp | null;
  score: number | null;
  manualOverrideScore: number | null;
  manualOverrideBy: string | null;
  manualOverrideNote: string | null;
  resultSummary: Record<string, unknown> | null;
  stdoutPath: string | null;
  stderrPath: string | null;
  artifactPaths: string[];
  errorMessage: string | null;
  submittedAt: Timestamp;
  startedAt: Timestamp | null;
  finishedAt: Timestamp | null;
}

export async function getProblemById(
  problemId: string,
): Promise<ProblemDoc | null> {
  if (!isSafeDocId(problemId)) return null;
  const snap = await getAdminDb().collection("problems").doc(problemId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as Omit<ProblemDoc, "id">) };
}

export async function createAwaitingUpload(params: {
  teamId: string;
  problem: ProblemDoc;
  safeName: string;
  ext: string;
  declaredBytes: number;
}): Promise<{ submissionId: string; storagePath: string }> {
  if (!isSafeDocId(params.teamId) || !isSafeDocId(params.problem.id)) {
    throw new SubmissionError("BAD_REQUEST", "Invalid team or problem ID.");
  }

  const submissionId = crypto.randomUUID();
  const storagePath = `submissions/${params.problem.id}/${params.teamId}/${submissionId}/${params.safeName}`;
  const now = Timestamp.now();
  const expires = Timestamp.fromMillis(
    now.toMillis() + UPLOAD_URL_TTL_SEC * 1000,
  );

  const doc: Omit<StoredSubmissionDoc, "id"> = {
    teamId: params.teamId,
    problemId: params.problem.id,
    track: params.problem.track,
    inputMode: "file",
    filename: params.safeName,
    fileExt: params.ext,
    storagePath,
    inlineCode: null,
    declaredBytes: params.declaredBytes,
    status: "awaiting_upload",
    attempts: 0,
    maxAttempts: 3,
    workerId: null,
    leaseExpiresAt: null,
    uploadExpiresAt: expires,
    score: null,
    manualOverrideScore: null,
    manualOverrideBy: null,
    manualOverrideNote: null,
    resultSummary: null,
    stdoutPath: null,
    stderrPath: null,
    artifactPaths: [],
    errorMessage: null,
    submittedAt: now,
    startedAt: null,
    finishedAt: null,
  };

  await getAdminDb().collection("submissions").doc(submissionId).set(doc);
  return { submissionId, storagePath };
}

export async function enqueueUploadedSubmission(params: {
  submissionId: string;
  teamId: string;
  actualBytes: number;
}): Promise<StoredSubmissionDoc> {
  const db = getAdminDb();
  const subRef = db.collection("submissions").doc(params.submissionId);

  return db.runTransaction(async (tx) => {
    const subSnap = await tx.get(subRef);
    if (!subSnap.exists) {
      throw new SubmissionError("NOT_FOUND", "Submission not found.");
    }
    const sub = {
      id: subSnap.id,
      ...(subSnap.data() as Omit<StoredSubmissionDoc, "id">),
    };

    if (sub.teamId !== params.teamId) {
      throw new SubmissionError("FORBIDDEN", "Not your team's submission.");
    }
    if (sub.status !== "awaiting_upload") {
      throw new SubmissionError("CONFLICT", "Submission already finalized.");
    }
    if (sub.uploadExpiresAt && sub.uploadExpiresAt.toMillis() < Date.now()) {
      throw new SubmissionError(
        "GONE",
        "Upload window expired. Request a new upload URL.",
      );
    }

    const problemSnap = await tx.get(
      db.collection("problems").doc(sub.problemId),
    );
    if (!problemSnap.exists) {
      throw new SubmissionError("NOT_FOUND", "Problem not found.");
    }
    const problem = {
      id: problemSnap.id,
      ...(problemSnap.data() as Omit<ProblemDoc, "id">),
    };
    try {
      assertProblemWindowOpen(problem);
    } catch (err) {
      throw new SubmissionError(
        "BAD_REQUEST",
        err instanceof Error ? err.message : "Problem closed.",
      );
    }

    const cap = Math.min(problem.maxFileBytes, HARD_MAX_FILE_BYTES);
    if (params.actualBytes <= 0 || params.actualBytes > cap) {
      throw new SubmissionError(
        "BAD_FILE_SIZE",
        `File exceeds allowed limit (${cap} bytes).`,
      );
    }

    const cdRef = db
      .collection("submitCooldowns")
      .doc(`${params.teamId}_${sub.problemId}`);
    const cdSnap = await tx.get(cdRef);
    const cooldownMs = (problem.cooldownSec || DEFAULT_COOLDOWN_SEC) * 1000;
    const lastMs =
      (cdSnap.data()?.lastSubmittedAt as Timestamp | undefined)?.toMillis() ??
      0;

    if (Date.now() - lastMs < cooldownMs) {
      const waitSec = Math.ceil((cooldownMs - (Date.now() - lastMs)) / 1000);
      throw new SubmissionError(
        "RATE_LIMIT",
        `Please wait ${waitSec}s before submitting again.`,
      );
    }

    const now = Timestamp.now();
    tx.update(subRef, {
      status: "queued",
      declaredBytes: params.actualBytes,
      submittedAt: now,
      uploadExpiresAt: null,
    });
    tx.set(cdRef, {
      lastSubmittedAt: now,
      teamId: params.teamId,
      problemId: sub.problemId,
    });

    return {
      ...sub,
      status: "queued",
      declaredBytes: params.actualBytes,
      submittedAt: now,
    };
  });
}

export async function enqueueInlineSubmission(params: {
  teamId: string;
  problemId: string;
  filename: string;
  ext: string;
  code: string;
}): Promise<StoredSubmissionDoc> {
  if (!isSafeDocId(params.teamId) || !isSafeDocId(params.problemId)) {
    throw new SubmissionError("BAD_REQUEST", "Invalid team or problem ID.");
  }

  const db = getAdminDb();
  const submissionId = crypto.randomUUID();
  const subRef = db.collection("submissions").doc(submissionId);
  const problemRef = db.collection("problems").doc(params.problemId);
  const cdRef = db
    .collection("submitCooldowns")
    .doc(`${params.teamId}_${params.problemId}`);

  return db.runTransaction(async (tx) => {
    const problemSnap = await tx.get(problemRef);
    if (!problemSnap.exists) {
      throw new SubmissionError("NOT_FOUND", "Problem not found.");
    }
    const problem = {
      id: problemSnap.id,
      ...(problemSnap.data() as Omit<ProblemDoc, "id">),
    };
    try {
      assertProblemWindowOpen(problem);
    } catch (err) {
      throw new SubmissionError(
        "BAD_REQUEST",
        err instanceof Error ? err.message : "Problem closed.",
      );
    }

    if (!problem.inputModes.includes("inline")) {
      throw new SubmissionError(
        "BAD_REQUEST",
        "This problem does not accept inline code.",
      );
    }
    if (!problem.allowedExtensions.includes(params.ext)) {
      throw new SubmissionError(
        "BAD_REQUEST",
        `Extension .${params.ext} is not allowed.`,
      );
    }

    const bytes = Buffer.byteLength(params.code, "utf8");
    if (bytes === 0 || bytes > problem.maxInlineBytes) {
      throw new SubmissionError(
        "BAD_REQUEST",
        `Inline code must be 1..${problem.maxInlineBytes} bytes.`,
      );
    }

    const cdSnap = await tx.get(cdRef);
    const cooldownMs = (problem.cooldownSec || DEFAULT_COOLDOWN_SEC) * 1000;
    const lastMs =
      (cdSnap.data()?.lastSubmittedAt as Timestamp | undefined)?.toMillis() ??
      0;

    if (Date.now() - lastMs < cooldownMs) {
      const waitSec = Math.ceil((cooldownMs - (Date.now() - lastMs)) / 1000);
      throw new SubmissionError(
        "RATE_LIMIT",
        `Please wait ${waitSec}s before submitting again.`,
      );
    }

    const now = Timestamp.now();
    const doc: Omit<StoredSubmissionDoc, "id"> = {
      teamId: params.teamId,
      problemId: problem.id,
      track: problem.track,
      inputMode: "inline",
      filename: params.filename,
      fileExt: params.ext,
      storagePath: null,
      inlineCode: params.code,
      declaredBytes: bytes,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      workerId: null,
      leaseExpiresAt: null,
      uploadExpiresAt: null,
      score: null,
      manualOverrideScore: null,
      manualOverrideBy: null,
      manualOverrideNote: null,
      resultSummary: null,
      stdoutPath: null,
      stderrPath: null,
      artifactPaths: [],
      errorMessage: null,
      submittedAt: now,
      startedAt: null,
      finishedAt: null,
    };

    tx.set(subRef, doc);
    tx.set(cdRef, {
      lastSubmittedAt: now,
      teamId: params.teamId,
      problemId: problem.id,
    });

    return { id: submissionId, ...doc };
  });
}

export async function requeueSubmission(submissionId: string): Promise<void> {
  if (!isSafeDocId(submissionId)) {
    throw new SubmissionError("BAD_REQUEST", "Invalid submission ID.");
  }
  const ref = getAdminDb().collection("submissions").doc(submissionId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new SubmissionError("NOT_FOUND", "Submission not found.");
  }
  await ref.update({
    status: "queued",
    attempts: 0,
    workerId: null,
    leaseExpiresAt: null,
    errorMessage: null,
    startedAt: null,
    finishedAt: null,
    submittedAt: FieldValue.serverTimestamp(),
  });
}

export async function overrideSubmissionScore(params: {
  submissionId: string;
  score: number;
  actorEmail: string;
  note: string;
}): Promise<void> {
  if (!isSafeDocId(params.submissionId)) {
    throw new SubmissionError("BAD_REQUEST", "Invalid submission ID.");
  }
  const ref = getAdminDb().collection("submissions").doc(params.submissionId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new SubmissionError("NOT_FOUND", "Submission not found.");
  }
  await ref.update({
    manualOverrideScore: params.score,
    manualOverrideBy: params.actorEmail,
    manualOverrideNote: params.note.slice(0, 500),
    manualOverrideAt: FieldValue.serverTimestamp(),
  });
}
