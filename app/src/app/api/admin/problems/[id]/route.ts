import {
  isJsonRequest,
  isSafeDocId,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import type { ProblemDoc } from "@/lib/submissions/types";
import {
  HARD_MAX_FILE_BYTES,
  MAX_INLINE_CODE_BYTES,
  clampFinite,
  isTrack,
  parseOptionalIso,
  sanitizeInputModes,
} from "@/lib/submissions/validation";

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
    return jsonNoStore({ error: "Invalid problem ID." }, { status: 400 });
  }

  const ref = getAdminDb().collection("problems").doc(id);
  const existing = await ref.get();
  if (!existing.exists) {
    return jsonNoStore({ error: "Not found." }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  const current = existing.data() as Omit<ProblemDoc, "id">;
  const nextTrack = body.track !== undefined ? body.track : current.track;
  if (!isTrack(nextTrack)) {
    return jsonNoStore({ error: "Invalid track." }, { status: 400 });
  }

  const patch: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
    updatedBy: auth.session.email ?? auth.session.uid,
  };

  if (body.title !== undefined) patch.title = String(body.title).slice(0, 120);
  if (body.track !== undefined) patch.track = nextTrack;
  if (body.description !== undefined)
    patch.description = String(body.description);
  if (body.starterCode !== undefined)
    patch.starterCode = String(body.starterCode);
  if (body.inputModes !== undefined || body.track !== undefined) {
    patch.inputModes = sanitizeInputModes(
      body.inputModes ?? current.inputModes,
      nextTrack,
    );
  }
  if (Array.isArray(body.allowedExtensions)) {
    const parsedExts = body.allowedExtensions
      .map((e) => String(e).replace(/^\./, "").trim().toLowerCase())
      .filter(Boolean);
    if (parsedExts.length > 0) {
      patch.allowedExtensions = Array.from(new Set(parsedExts));
    }
  }
  if (body.maxFileBytes !== undefined) {
    patch.maxFileBytes = Math.floor(
      clampFinite(
        body.maxFileBytes,
        current.maxFileBytes,
        1024,
        HARD_MAX_FILE_BYTES,
      ),
    );
  }
  if (body.maxInlineBytes !== undefined) {
    patch.maxInlineBytes = Math.floor(
      clampFinite(
        body.maxInlineBytes,
        current.maxInlineBytes,
        1024,
        MAX_INLINE_CODE_BYTES,
      ),
    );
  }
  if (body.timeLimitSec !== undefined) {
    patch.timeLimitSec = Math.floor(
      clampFinite(body.timeLimitSec, current.timeLimitSec, 1, 120),
    );
  }
  if (body.memoryLimitMb !== undefined) {
    patch.memoryLimitMb = Math.floor(
      clampFinite(body.memoryLimitMb, current.memoryLimitMb, 128, 2048),
    );
  }
  if (body.cpuLimit !== undefined) {
    patch.cpuLimit = clampFinite(body.cpuLimit, current.cpuLimit, 0.25, 4.0);
  }
  if (body.cooldownSec !== undefined) {
    patch.cooldownSec = Math.floor(
      clampFinite(body.cooldownSec, current.cooldownSec, 5, 600),
    );
  }
  if (body.maxScore !== undefined) {
    patch.maxScore = clampFinite(body.maxScore, current.maxScore, 1, 100000);
  }
  if (body.opensAt !== undefined) {
    patch.opensAt = parseOptionalIso(body.opensAt);
  }
  if (body.closesAt !== undefined) {
    patch.closesAt = parseOptionalIso(body.closesAt);
  }
  if (body.isPublished !== undefined) {
    patch.isPublished = Boolean(body.isPublished);
  }
  if (body.harnessId !== undefined) patch.harnessId = String(body.harnessId);
  if (body.rubricNotes !== undefined) {
    patch.rubricNotes = String(body.rubricNotes);
  }

  await ref.update(patch);
  return jsonNoStore({ id, ...current, ...patch });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!verifySameOrigin(req)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  const auth = await requireRole(["super_admin", "problem_admin"]);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  if (!isSafeDocId(id)) {
    return jsonNoStore({ error: "Invalid problem ID." }, { status: 400 });
  }

  await getAdminDb().collection("problems").doc(id).delete();
  return jsonNoStore({ ok: true, id });
}
