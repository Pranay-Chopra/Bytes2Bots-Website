import {
  AdminForbiddenError,
  AdminNotFoundError,
  AdminValidationError,
  deleteAdmin,
  updateAdmin,
} from "@/lib/admin/queries";
import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { isAdminRole, type AdminRole } from "@/lib/auth/types";

type RouteContext = {
  params: Promise<{ email: string }>;
};

function decodeEmailParam(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return jsonNoStore(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }

  const auth = await requireRole(["super_admin"]);
  if (!auth.session) return auth.response;

  const { email: rawEmail } = await context.params;
  const email = decodeEmailParam(rawEmail);
  if (!email) {
    return jsonNoStore({ error: "Invalid email parameter." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonNoStore({ error: "Invalid request payload." }, { status: 400 });
  }

  const raw = body as { role?: unknown; active?: unknown };
  const hasRole = "role" in raw;
  const hasActive = "active" in raw;

  if (!hasRole && !hasActive) {
    return jsonNoStore(
      { error: "Provide role and/or active to update." },
      { status: 400 },
    );
  }
  if (hasRole && !isAdminRole(raw.role)) {
    return jsonNoStore(
      { error: "Role must be super_admin, user_admin, or problem_admin." },
      { status: 400 },
    );
  }
  if (hasActive && typeof raw.active !== "boolean") {
    return jsonNoStore({ error: "active must be a boolean." }, { status: 400 });
  }

  try {
    const admin = await updateAdmin({
      email,
      actorEmail: auth.session.email,
      role: hasRole ? (raw.role as AdminRole) : undefined,
      active: hasActive ? (raw.active as boolean) : undefined,
    });
    return jsonNoStore({ admin });
  } catch (err) {
    if (err instanceof AdminValidationError) {
      return jsonNoStore({ error: err.message }, { status: 400 });
    }
    if (err instanceof AdminForbiddenError) {
      return jsonNoStore({ error: err.message }, { status: 403 });
    }
    if (err instanceof AdminNotFoundError) {
      return jsonNoStore({ error: err.message }, { status: 404 });
    }
    console.error("[admin/admins/patch] Error:", err);
    return jsonNoStore({ error: "Failed to update admin." }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ error: "Forbidden origin." }, { status: 403 });
  }

  const auth = await requireRole(["super_admin"]);
  if (!auth.session) return auth.response;

  const { email: rawEmail } = await context.params;
  const email = decodeEmailParam(rawEmail);
  if (!email) {
    return jsonNoStore({ error: "Invalid email parameter." }, { status: 400 });
  }

  try {
    await deleteAdmin({ email, actorEmail: auth.session.email });
    return jsonNoStore({ ok: true, email: email.trim().toLowerCase() });
  } catch (err) {
    if (err instanceof AdminValidationError) {
      return jsonNoStore({ error: err.message }, { status: 400 });
    }
    if (err instanceof AdminForbiddenError) {
      return jsonNoStore({ error: err.message }, { status: 403 });
    }
    if (err instanceof AdminNotFoundError) {
      return jsonNoStore({ error: err.message }, { status: 404 });
    }
    console.error("[admin/admins/delete] Error:", err);
    return jsonNoStore({ error: "Failed to remove admin." }, { status: 500 });
  }
}
