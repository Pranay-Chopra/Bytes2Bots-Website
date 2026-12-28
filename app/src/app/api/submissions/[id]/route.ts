import { isSafeDocId, jsonNoStore } from "@/lib/auth/security";
import { getSession } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firebase/admin";
import { createSignedDownloadUrl } from "@/lib/submissions/s3";
import {
  BROWSER_PREVIEW_FORMATS,
  type CadViewerProps,
} from "@/lib/submissions/types";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session) return jsonNoStore({ error: "Unauthorized." }, { status: 401 });

  const { id } = await context.params;
  if (!isSafeDocId(id)) {
    return jsonNoStore({ error: "Invalid submission ID." }, { status: 400 });
  }

  const snap = await getAdminDb().collection("submissions").doc(id).get();
  if (!snap.exists)
    return jsonNoStore({ error: "Not found." }, { status: 404 });

  const d = snap.data() ?? {};
  const isAdmin =
    session.role === "problem_admin" || session.role === "super_admin";
  const isOwner = Boolean(session.teamId && d.teamId === session.teamId);
  if (!isAdmin && !isOwner) {
    return jsonNoStore({ error: "Forbidden." }, { status: 403 });
  }

  const artifacts = Array.isArray(d.artifactPaths)
    ? (d.artifactPaths as string[])
    : [];
  const replayPath = artifacts.find((p) => p.endsWith("/replay.json")) ?? null;
  const isPreviewableCad =
    d.track === "cad" && BROWSER_PREVIEW_FORMATS.has(String(d.fileExt ?? ""));

  const [stdoutUrl, stderrUrl, fileUrl, previewUrl, replayUrl] =
    await Promise.all([
      typeof d.stdoutPath === "string"
        ? createSignedDownloadUrl(d.stdoutPath)
        : Promise.resolve(null),
      typeof d.stderrPath === "string"
        ? createSignedDownloadUrl(d.stderrPath)
        : Promise.resolve(null),
      typeof d.storagePath === "string"
        ? createSignedDownloadUrl(
            d.storagePath,
            300,
            String(d.filename ?? "file"),
          )
        : Promise.resolve(null),
      typeof d.storagePath === "string" && isPreviewableCad
        ? createSignedDownloadUrl(d.storagePath, 300)
        : Promise.resolve(null),
      replayPath
        ? createSignedDownloadUrl(replayPath, 300)
        : Promise.resolve(null),
    ]);

  const viewer: CadViewerProps | null =
    isPreviewableCad && previewUrl
      ? {
          url: previewUrl,
          format: d.fileExt as CadViewerProps["format"],
          filename: String(d.filename ?? "model.stl"),
        }
      : null;

  return jsonNoStore({
    id: snap.id,
    teamId: d.teamId,
    problemId: d.problemId,
    track: d.track,
    filename: d.filename,
    status: d.status,
    score: d.score ?? null,
    manualOverrideScore: d.manualOverrideScore ?? null,
    resultSummary: d.resultSummary ?? null,
    errorMessage: d.errorMessage ?? null,
    stdoutUrl,
    stderrUrl,
    fileUrl,
    replayUrl,
    viewer,
    inlineCode: isAdmin ? (d.inlineCode ?? null) : undefined,
  });
}
