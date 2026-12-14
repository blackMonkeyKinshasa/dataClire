type AuthLikeError = {
  message?: string;
  code?: string;
} | null | undefined;

export function authErrorMessage(error: AuthLikeError, fallback: string) {
  const code = (error?.code ?? "").toLowerCase();
  const message = (error?.message ?? "").toLowerCase();
  const blob = `${code} ${message}`;

  if (
    blob.includes("over_email_send_rate_limit") ||
    blob.includes("rate limit") ||
    blob.includes("only request this after")
  ) {
    return "Trop de codes envoyés. Attendez une minute avant de réessayer.";
  }
  if (
    blob.includes("otp_expired") ||
    blob.includes("token has expired") ||
    (blob.includes("expired") && blob.includes("otp"))
  ) {
    return "Ce code a expiré. Demandez-en un nouveau.";
  }
  if (blob.includes("otp_disabled")) {
    return "L’authentification par code n’est pas activée sur ce projet Supabase.";
  }
  if (
    blob.includes("user_not_found") ||
    blob.includes("signups not allowed") ||
    message.includes("user not found")
  ) {
    return "Aucun compte pour cet email. Créez un essai d’abord.";
  }
  if (
    blob.includes("token has expired or is invalid") ||
    (blob.includes("invalid") &&
      (blob.includes("otp") || blob.includes("token") || blob.includes("code")))
  ) {
    return "Code invalide ou expiré. Vérifiez les 6 chiffres, ou demandez un nouveau code.";
  }
  if (blob.includes("unable to validate email") || blob.includes("invalid email")) {
    return "Cet email n’est pas valide.";
  }
  if (blob.includes("error sending") || blob.includes("error sending magiclink")) {
    return "L’email n’a pas pu partir. Vérifiez le modèle Magic Link ({{ .Token }}) dans Supabase.";
  }
  return fallback;
}

export const MISSING_SUPABASE_ENV =
  "Ajoutez l’URL et la clé publishable Supabase dans .env.local, puis relancez npm run dev.";
