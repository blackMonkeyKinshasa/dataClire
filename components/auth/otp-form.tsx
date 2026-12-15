"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import HCaptcha from "@hcaptcha/react-hcaptcha";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { MISSING_SUPABASE_ENV, authErrorMessage } from "@/lib/auth/errors";
import { applyAuthUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isValidPhone } from "@/lib/auth/phone";
import { captchaSiteKey, isCaptchaCancelled } from "@/lib/auth/captcha";
import { getLocale, tr } from "@/lib/i18n";

const RESEND_SECONDS = 60;
const SITE_KEY = captchaSiteKey();

type OtpFormProps = {
  mode: "login" | "signup";
  submitLabel: string;
};

export function OtpForm({ mode, submitLabel }: OtpFormProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [institution, setInstitution] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const captcha = useRef<HCaptcha>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function sendCode() {
    if (!isSupabaseConfigured()) {
      toast.error(MISSING_SUPABASE_ENV);
      return false;
    }

    // Jeton à usage unique : un nouveau pour chaque envoi (premier envoi comme renvoi).
    // Mode invisible : le défi ne s'affiche que si hCaptcha a un doute.
    let captchaToken: string | undefined;
    if (SITE_KEY) {
      try {
        captchaToken = (await captcha.current?.execute({ async: true }))?.response;
      } catch (reason) {
        if (!isCaptchaCancelled(reason)) {
          toast.error(tr("Vérification anti-robot impossible. Rechargez la page et réessayez.", "Bot check failed. Reload the page and try again."));
        }
        return false;
      }
      if (!captchaToken) {
        toast.error(tr("Vérification anti-robot pas encore prête. Réessayez dans un instant.", "Bot check not ready yet. Try again in a moment."));
        return false;
      }
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        captchaToken,
        shouldCreateUser: mode === "signup",
        data:
          mode === "signup"
            ? {
                full_name: fullName.trim(),
                institution: institution.trim() || undefined,
                // Facultatif ; la base ne le garde que s'il est au format international (+243…).
                phone: phone.trim() || undefined,
              }
            : undefined,
      },
    });
    captcha.current?.resetCaptcha();

    if (error) {
      toast.error(
        authErrorMessage(
          error,
          mode === "signup"
            ? tr("Impossible d’envoyer le code. Réessayez dans une minute.", "Could not send the code. Try again in a minute.")
            : tr("Impossible d’envoyer le code. Vérifiez l’email, ou créez un essai.", "Could not send the code. Check the email, or start a trial."),
        ),
      );
      return false;
    }

    setStep("code");
    setOtp("");
    setCooldown(RESEND_SECONDS);
    toast.success(tr(`Un code à 6 chiffres a été envoyé à ${email}.`, `A 6-digit code was sent to ${email}.`));
    return true;
  }

  async function onEmailSubmit(event: FormEvent) {
    event.preventDefault();
    if (mode === "signup" && fullName.trim().length < 2) {
      toast.error(tr("Indiquez votre nom complet.", "Enter your full name."));
      return;
    }
    if (mode === "signup" && phone.trim() && !isValidPhone(phone)) {
      toast.error(tr("Numéro au format international, par exemple +243 81 234 5678 — ou laissez vide.", "Use the international format, e.g. +243 81 234 5678 — or leave it empty."));
      return;
    }
    setPending(true);
    try {
      await sendCode();
    } finally {
      setPending(false);
    }
  }

  async function onCodeSubmit(event: FormEvent) {
    event.preventDefault();
    const token = otp.replace(/\s/g, "");
    if (!/^\d{6}$/.test(token)) {
      toast.error(tr("Le code comporte 6 chiffres.", "The code has 6 digits."));
      return;
    }
    if (!isSupabaseConfigured()) {
      toast.error(MISSING_SUPABASE_ENV);
      return;
    }

    setPending(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.verifyOtp({
        email,
        token,
        type: "email",
      });
      if (error || !data.user) {
        toast.error(
          authErrorMessage(error, tr("Code invalide ou expiré. Demandez un nouveau code.", "Invalid or expired code. Ask for a new code.")),
        );
        return;
      }
      await applyAuthUser(data.user);
      toast.success(
        mode === "signup"
          ? tr("Compte créé. Bienvenue dans le workbench.", "Account created. Welcome to the workbench.")
          : tr("Session ouverte. Bienvenue dans le workbench.", "Signed in. Welcome to the workbench."),
      );
      router.push("/app");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const captchaWidget = SITE_KEY ? (
    <>
      <HCaptcha ref={captcha} sitekey={SITE_KEY} size="invisible" sentry={false} languageOverride={getLocale()} />
      <p className="text-xs text-muted-foreground">
        {tr("Protégé par hCaptcha : sa ", "Protected by hCaptcha: its ")}
        <a className="underline underline-offset-2" href="https://www.hcaptcha.com/privacy" target="_blank" rel="noreferrer">
          {tr("politique de confidentialité", "Privacy Policy")}
        </a>
        {tr(" et ses ", " and ")}
        <a className="underline underline-offset-2" href="https://www.hcaptcha.com/terms" target="_blank" rel="noreferrer">
          {tr("conditions d’utilisation", "Terms of Service")}
        </a>
        {tr(" s’appliquent.", " apply.")}
      </p>
    </>
  ) : null;

  if (step === "code") {
    return (
      <form className="space-y-4" onSubmit={onCodeSubmit}>
        <p className="text-sm text-muted-foreground">
          {tr("Saisissez le code reçu à", "Enter the code sent to")}{" "}
          <span className="font-semibold text-foreground">{email}</span>.{" "}
          {tr("Il expire dans une heure.", "It expires in one hour.")}
        </p>
        <div>
          <Label htmlFor="otp">{tr("Code à 6 chiffres", "6-digit code")}</Label>
          <Input
            id="otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={otp}
            onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
            className="h-12 font-mono text-center text-2xl tracking-[0.4em]"
            aria-describedby="otp-help"
          />
          <p id="otp-help" className="mt-1.5 text-xs text-muted-foreground">
            {tr("Vérifiez aussi les spams. Un nouveau code toutes les 60 secondes.", "Check your spam folder too. One new code every 60 seconds.")}
          </p>
        </div>
        <Button type="submit" className="min-h-11 w-full" variant="accent" disabled={pending || otp.length !== 6}>
          {pending ? tr("Vérification…", "Checking…") : tr("Valider le code", "Confirm the code")}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button
            type="button"
            className="min-h-11 text-cyan-600 underline-offset-2 hover:underline disabled:text-muted-foreground disabled:no-underline"
            disabled={pending || cooldown > 0}
            onClick={() => {
              void (async () => {
                setPending(true);
                try {
                  await sendCode();
                } finally {
                  setPending(false);
                }
              })();
            }}
          >
            {cooldown > 0 ? tr(`Renvoyer le code (${cooldown}s)`, `Resend the code (${cooldown}s)`) : tr("Renvoyer le code", "Resend the code")}
          </button>
          <button
            type="button"
            className="min-h-11 text-muted-foreground underline-offset-2 hover:underline"
            disabled={pending}
            onClick={() => {
              setStep("email");
              setOtp("");
            }}
          >
            {tr("Changer d’email", "Change email")}
          </button>
        </div>
        {captchaWidget}
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={onEmailSubmit}>
      {mode === "signup" ? (
        <>
          <div>
            <Label htmlFor="name">{tr("Nom complet", "Full name")}</Label>
            <Input
              id="name"
              autoComplete="name"
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="institution">{tr("Institution / laboratoire", "Institution / laboratory")}</Label>
            <Input
              id="institution"
              autoComplete="organization"
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="phone">
              {tr("Téléphone", "Phone")}{" "}
              <span className="font-normal text-muted-foreground">{tr("(facultatif)", "(optional)")}</span>
            </Label>
            <Input
              id="phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="+243 81 234 5678"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              aria-describedby="phone-help"
            />
            <p id="phone-help" className="mt-1.5 text-xs text-muted-foreground">
              {tr("Format international avec l’indicatif du pays. Sert uniquement à vous joindre au sujet de votre compte.", "International format with the country code. Only used to reach you about your account.")}
            </p>
          </div>
        </>
      ) : null}
      <div>
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <Button type="submit" className="min-h-11 w-full" variant="accent" disabled={pending}>
        {pending ? tr("Envoi du code…", "Sending the code…") : submitLabel}
      </Button>
      {captchaWidget}
    </form>
  );
}
