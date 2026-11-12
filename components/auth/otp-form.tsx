"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { MISSING_SUPABASE_ENV, authErrorMessage } from "@/lib/auth/errors";
import { applyAuthUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const RESEND_SECONDS = 60;

type OtpFormProps = {
  mode: "login" | "signup";
  submitLabel: string;
};

export function OtpForm({ mode, submitLabel }: OtpFormProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [institution, setInstitution] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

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

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: mode === "signup",
        data:
          mode === "signup"
            ? {
                full_name: fullName.trim(),
                institution: institution.trim() || undefined,
              }
            : undefined,
      },
    });

    if (error) {
      toast.error(
        authErrorMessage(
          error,
          mode === "signup"
            ? "Impossible d’envoyer le code. Réessayez dans une minute."
            : "Impossible d’envoyer le code. Vérifiez l’email, ou créez un essai.",
        ),
      );
      return false;
    }

    setStep("code");
    setOtp("");
    setCooldown(RESEND_SECONDS);
    toast.success(`Un code à 6 chiffres a été envoyé à ${email}.`);
    return true;
  }

  async function onEmailSubmit(event: FormEvent) {
    event.preventDefault();
    if (mode === "signup" && fullName.trim().length < 2) {
      toast.error("Indiquez votre nom complet.");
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
      toast.error("Le code comporte 6 chiffres.");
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
          authErrorMessage(error, "Code invalide ou expiré. Demandez un nouveau code."),
        );
        return;
      }
      await applyAuthUser(data.user);
      toast.success(
        mode === "signup"
          ? "Compte créé. Bienvenue dans le workbench."
          : "Session ouverte. Bienvenue dans le workbench.",
      );
      router.push("/app");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  if (step === "code") {
    return (
      <form className="space-y-4" onSubmit={onCodeSubmit}>
        <p className="text-sm text-muted-foreground">
          Saisissez le code reçu à <span className="font-semibold text-foreground">{email}</span>.
          Il expire dans une heure.
        </p>
        <div>
          <Label htmlFor="otp">Code à 6 chiffres</Label>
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
            Vérifiez aussi les spams. Un nouveau code toutes les 60 secondes.
          </p>
        </div>
        <Button type="submit" className="min-h-11 w-full" variant="accent" disabled={pending || otp.length !== 6}>
          {pending ? "Vérification…" : "Valider le code"}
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
            {cooldown > 0 ? `Renvoyer le code (${cooldown}s)` : "Renvoyer le code"}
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
            Changer d’email
          </button>
        </div>
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={onEmailSubmit}>
      {mode === "signup" ? (
        <>
          <div>
            <Label htmlFor="name">Nom complet</Label>
            <Input
              id="name"
              autoComplete="name"
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="institution">Institution / laboratoire</Label>
            <Input
              id="institution"
              autoComplete="organization"
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
            />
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
        {pending ? "Envoi du code…" : submitLabel}
      </Button>
    </form>
  );
}
