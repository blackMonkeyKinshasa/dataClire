"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { GoogleButton } from "@/components/auth/google-button";
import { OTP_EMAIL_FORM, OtpForm } from "@/components/auth/otp-form";
import { tr } from "@/lib/i18n";

const linkClass = "font-semibold text-cyan-700 underline underline-offset-2 dark:text-cyan-400";

/**
 * Connexion et inscription : les conditions sont acceptées avant tout, car le compte est
 * créé dès l'envoi du code ou le choix de Google. Case jamais cochée d'avance.
 */
export function SignInPanel() {
  const [accepted, setAccepted] = useState(false);
  const checkbox = useRef<HTMLInputElement>(null);

  return (
    <>
      <label className="mb-4 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm leading-6 has-checked:border-cyan-600 dark:has-checked:border-cyan-400">
        {/* `form` : la validation du navigateur l'exige avec l'adresse e-mail, sans être dans le formulaire. */}
        <input
          ref={checkbox}
          type="checkbox"
          name="terms"
          form={OTP_EMAIL_FORM}
          required
          checked={accepted}
          onChange={(event) => setAccepted(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-cyan-700 dark:accent-cyan-400"
        />
        <span>
          {tr("J'accepte les ", "I accept the ")}
          <Link href="/conditions" target="_blank" className={linkClass}>
            {tr("conditions générales d'utilisation", "terms of service")}
          </Link>
          {tr(" et les ", " and the ")}
          <Link href="/confidentialite" target="_blank" className={linkClass}>
            {tr("règles de confidentialité", "privacy policy")}
          </Link>
          .
        </span>
      </label>
      <GoogleButton accepted={accepted} onBlocked={() => checkbox.current?.reportValidity()} />
      <OtpForm submitLabel={tr("Recevoir un code", "Get a code")} />
    </>
  );
}
