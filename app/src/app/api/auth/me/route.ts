import { jsonNoStore } from "@/lib/auth/security";
import { getAccountSession } from "@/lib/auth/session";

export async function GET() {
  const session = await getAccountSession();
  if (!session) {
    return jsonNoStore({ error: "Unauthorized." }, { status: 401 });
  }
  return jsonNoStore({ user: session });
}
