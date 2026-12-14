import type { User } from "@supabase/supabase-js";
import type { UserProfile } from "@/types";

export function profileFromAuthUser(user: User): UserProfile {
  const meta = user.user_metadata ?? {};
  const email = user.email ?? "";
  return {
    id: user.id,
    email,
    fullName: String(meta.full_name || email.split("@")[0] || "Chercheur"),
    institution: String(meta.institution || "Laboratoire indépendant"),
    country: String(meta.country || "France"),
    discipline: String(meta.discipline || "Sciences sociales"),
    ...(typeof meta.phone === "string" && meta.phone ? { phone: meta.phone } : {}),
    createdAt: user.created_at,
  };
}
