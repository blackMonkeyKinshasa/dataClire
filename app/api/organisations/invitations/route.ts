import { json, sameOrigin } from "@/lib/publications/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceEnv } from "@/lib/supabase/service";

/**
 * Invite une personne dans une organisation (ADR 0020). Les droits sont vérifiés par la
 * base, avec la session de l'appelant (`invite_member` : admin, organisation d'équipe).
 *
 * - La personne s'est déjà connectée à DataClira : la base lui a envoyé une notification
 *   à accepter ou refuser → `{ delivery: "notified" }`.
 * - Pas encore de compte : un lien d'inscription lui est envoyé par e-mail (Supabase Auth,
 *   modèle « invite ») ; l'invitation l'attend à sa première connexion → `{ delivery: "emailed" }`.
 * - E-mail impossible (clé serveur absente, envoi refusé) : l'invitation reste enregistrée
 *   → `{ delivery: "saved" }`, à signaler à la personne autrement.
 */
const ROLES = new Set(["admin", "researcher", "analyst", "viewer"]);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "forbidden" }, 403);
  const body = (await request.json().catch(() => null)) as { orgId?: unknown; email?: unknown; role?: unknown } | null;
  const orgId = typeof body?.orgId === "string" ? body.orgId : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = typeof body?.role === "string" ? body.role : "";
  if (!orgId || !EMAIL.test(email) || email.length > 254 || !ROLES.has(role)) return json({ error: "invalid" }, 400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) return json({ error: "sign_in_required" }, 401);

  const invited = await supabase.rpc("invite_member", { p_org: orgId, p_email: email, p_role: role });
  if (invited.error || !invited.data) {
    const message = invited.error?.message ?? "";
    const status = invited.error?.code === "42501" ? 403 : invited.error?.code === "54000" ? 429 : 400;
    return json({ error: "refused", message: message.replace(/^.*?:\s*/, "") || message }, status);
  }
  const invitation = invited.data as string;

  const account = await supabase.rpc("invitation_has_account", { p_invitation: invitation });
  if (account.data === true) return json({ invitation, delivery: "notified" });
  if (!serviceEnv()) return json({ invitation, delivery: "saved", reason: "email_unavailable" });

  const [{ data: org }, { data: me }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle<{ name: string }>(),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle<{ full_name: string | null }>(),
  ]);
  const origin = request.headers.get("origin") ?? new URL(request.url).origin;
  const redirectTo = `${origin}/login?${new URLSearchParams({ email, next: "/app/organisation" })}`;
  const { error } = await createServiceClient().auth.admin.inviteUserByEmail(email, {
    redirectTo,
    data: { invited_to: org?.name ?? "", invited_by: me?.full_name || user.email || "" },
  });
  if (error) {
    console.error("DataClira invitations : e-mail non envoyé", error.status, error.code);
    return json({ invitation, delivery: "saved", reason: "email_failed" });
  }
  return json({ invitation, delivery: "emailed" });
}
