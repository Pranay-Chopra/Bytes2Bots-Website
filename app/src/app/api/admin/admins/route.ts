import {
  AdminConflictError,
  AdminValidationError,
  createAdmin,
  listAdmins,
} from "@/lib/admin/queries";
import {
  isJsonRequest,
  jsonNoStore,
  verifySameOrigin,
} from "@/lib/auth/security";
import { requireRole } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/auth/types";

export async function GET() {
  const auth = await requireRole(["super_admin"]);
  if (!auth.session) return auth.response;

  try {
    const admins = await listAdmins();
    return jsonNoStore({ admins });
  } catch (err) {
    console.error("[admin/admins/get] Error:", err);
    return jsonNoStore({ error: "Failed to load admins." }, { status: 500 });
  }
}

export async function POST(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonNoStore({ error: "Invalid request payload." }, { status: 400 });
  }

  const raw = body as { email?: unknown; role?: unknown };
  if (typeof raw.email !== "string") {
    return jsonNoStore({ error: "Email is required." }, { status: 400 });
  }
  if (!isAdminRole(raw.role)) {
    return jsonNoStore(
      { error: "Role must be super_admin, user_admin, or problem_admin." },
      { status: 400 },
    );
  }

  try {
    const admin = await createAdmin({
      email: raw.email,
      role: raw.role,
      addedBy: auth.session.email ?? auth.session.uid,
    });
    return jsonNoStore({ admin }, { status: 201 });
  } catch (err) {
    if (err instanceof AdminValidationError) {
      return jsonNoStore({ error: err.message }, { status: 400 });
    }
    if (err instanceof AdminConflictError) {
      return jsonNoStore({ error: err.message }, { status: 409 });
    }
    console.error("[admin/admins/post] Error:", err);
    return jsonNoStore({ error: "Failed to add admin." }, { status: 500 });
  }
}
