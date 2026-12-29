import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  DEFAULT_ALLOWED_EXTENSIONS,
  type ProblemDoc,
} from "@/lib/submissions/types";
import {
  HARD_MAX_FILE_BYTES,
  MAX_INLINE_CODE_BYTES,
  clampFinite,
  isTrack,
  isValidProblemSlug,
  parseOptionalIso,
  sanitizeInputModes,
} from "@/lib/submissions/validation";

export async function GET() {
  const auth = await requireRole(["super_admin", "problem_admin"]);
  if (auth.response) return auth.response;

  const snap = await getAdminDb()
    .collection("problems")
    .orderBy("updatedAt", "desc")
    .get();
  return jsonNoStore({
    problems: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
  });
}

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
  const auth = await requireRole(["super_admin", "problem_admin"]);
  if (auth.response) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  const id = String(body.id ?? "")
    .trim()
    .toLowerCase();
  if (!isValidProblemSlug(id) || !isTrack(body.track)) {
    return jsonNoStore(
      { error: "Valid slug id (a-z, 0-9, -) and track are required." },
      { status: 400 },
    );
  }

  const parsedExts = Array.isArray(body.allowedExtensions)
    ? body.allowedExtensions
        .map((e) => String(e).replace(/^\./, "").trim().toLowerCase())
        .filter(Boolean)
    : [];

  const doc: Omit<ProblemDoc, "id"> = {
    title: String(body.title ?? id).slice(0, 120),
    track: body.track,
    description: String(body.description ?? ""),
    starterCode: String(body.starterCode ?? ""),
    inputModes: sanitizeInputModes(body.inputModes, body.track),
    allowedExtensions:
      parsedExts.length > 0
        ? Array.from(new Set(parsedExts))
        : DEFAULT_ALLOWED_EXTENSIONS[body.track],
    maxFileBytes: Math.floor(
      clampFinite(
        body.maxFileBytes,
        25 * 1024 * 1024,
        1024,
        HARD_MAX_FILE_BYTES,
      ),
    ),
    maxInlineBytes: Math.floor(
      clampFinite(
        body.maxInlineBytes,
        MAX_INLINE_CODE_BYTES,
        1024,
        MAX_INLINE_CODE_BYTES,
      ),
    ),
    timeLimitSec: Math.floor(clampFinite(body.timeLimitSec, 15, 1, 120)),
    memoryLimitMb: Math.floor(clampFinite(body.memoryLimitMb, 512, 128, 2048)),
    cpuLimit: clampFinite(body.cpuLimit, 1.0, 0.25, 4.0),
    cooldownSec: Math.floor(clampFinite(body.cooldownSec, 45, 5, 600)),
    maxScore: clampFinite(body.maxScore, 100, 1, 100000),
    opensAt: parseOptionalIso(body.opensAt),
    closesAt: parseOptionalIso(body.closesAt),
    isPublished: Boolean(body.isPublished),
    harnessId: String(body.harnessId ?? "default"),
    rubricNotes: String(body.rubricNotes ?? ""),
    updatedAt: new Date().toISOString(),
    updatedBy: auth.session.email ?? auth.session.uid,
  };

  try {
    await getAdminDb().collection("problems").doc(id).create(doc);
  } catch (err) {
    const code = (err as { code?: number | string })?.code;
    if (code === 6 || code === "already-exists" || code === "ALREADY_EXISTS") {
      return jsonNoStore(
        { error: `Problem "${id}" already exists.` },
        { status: 409 },
      );
    }
    throw err;
  }
  return jsonNoStore({ id, ...doc }, { status: 201 });
}
