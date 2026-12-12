"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LabelWithHelp } from "@/components/ui/field-help";
import { Input, Label } from "@/components/ui/input";
import {
  CONNECTOR_ERROR_FR,
  ConnectorRequestError,
  KOBO_SERVERS,
  listRemoteForms,
  type ConnectorAccess,
  type ConnectorProvider,
  type RemoteForm,
} from "@/lib/connectors/client";
import { HELP } from "@/lib/help/copy";
import { formatNumber, tr } from "@/lib/i18n";

export type RemoteSelection = { access: ConnectorAccess; form: RemoteForm };

const OTHER = "__other__";
const memoryKey = (provider: ConnectorProvider) => `dataclira.connector.${provider}`;

/** Adresse du serveur et e-mail mémorisés sur cet appareil ; jamais le jeton ni le mot de passe. */
function readMemory(provider: ConnectorProvider): { server?: string; email?: string } {
  try {
    return JSON.parse(localStorage.getItem(memoryKey(provider)) ?? "{}") as { server?: string; email?: string };
  } catch {
    return {};
  }
}

export function RemoteSource({
  provider,
  disabled,
  onChange,
}: {
  provider: ConnectorProvider;
  disabled: boolean;
  onChange: (selection: RemoteSelection | null) => void;
}) {
  const kobo = provider === "kobo";
  const [preset, setPreset] = useState<string>(KOBO_SERVERS[0].value);
  const [server, setServer] = useState("");
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forms, setForms] = useState<RemoteForm[] | null>(null);
  const [formId, setFormId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Valeurs mémorisées : lues après le montage (localStorage absent côté serveur).
    const memory = readMemory(provider);
    /* eslint-disable react-hooks/set-state-in-effect */
    if (memory.server) {
      if (kobo && KOBO_SERVERS.some((item) => item.value === memory.server)) setPreset(memory.server);
      else {
        if (kobo) setPreset(OTHER);
        setServer(memory.server);
      }
    }
    if (memory.email) setEmail(memory.email);
    setForms(null);
    setFormId("");
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [provider, kobo]);

  const serverUrl = kobo && preset !== OTHER ? preset : server.trim();
  const access: ConnectorAccess = kobo ? { server: serverUrl, token } : { server: serverUrl, email, password };

  function reset() {
    setForms(null);
    setFormId("");
    onChange(null);
  }

  async function connect() {
    setLoading(true);
    setError(null);
    try {
      const list = await listRemoteForms(provider, access);
      setForms(list);
      const first = list[0];
      setFormId(first?.id ?? "");
      onChange(first ? { access, form: first } : null);
      try {
        localStorage.setItem(memoryKey(provider), JSON.stringify({ server: serverUrl, email: kobo ? undefined : email }));
      } catch {
        // stockage indisponible : rien à mémoriser
      }
    } catch (caught) {
      const code = caught instanceof ConnectorRequestError ? caught.message : "upstream";
      setError(CONNECTOR_ERROR_FR[code] ?? CONNECTOR_ERROR_FR.upstream);
      reset();
    } finally {
      setLoading(false);
    }
  }

  function pickForm(id: string) {
    setFormId(id);
    const form = forms?.find((item) => item.id === id);
    onChange(form ? { access, form } : null);
  }

  const ready = Boolean(serverUrl) && (kobo ? Boolean(token.trim()) : Boolean(email.trim() && password));

  return (
    <div className="space-y-3 rounded-2xl border border-dashed border-cyan-500/40 bg-cyan-500/5 p-5">
      {kobo ? (
        <div>
          <LabelWithHelp htmlFor="remote-server" help={HELP.connectors.koboServer}>
            {tr("Serveur KoboToolbox", "KoboToolbox server")}
          </LabelWithHelp>
          <select
            id="remote-server"
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            value={preset}
            disabled={disabled || loading}
            onChange={(event) => {
              setPreset(event.target.value);
              reset();
            }}
          >
            {KOBO_SERVERS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
            <option value={OTHER}>{tr("Autre serveur (adresse personnalisée)", "Other server (custom address)")}</option>
          </select>
        </div>
      ) : null}
      {!kobo || preset === OTHER ? (
        <div>
          <LabelWithHelp htmlFor="remote-url" help={kobo ? HELP.connectors.koboServer : HELP.connectors.odkServer}>
            {tr("Adresse du serveur", "Server address")}
          </LabelWithHelp>
          <Input
            id="remote-url"
            inputMode="url"
            autoComplete="url"
            placeholder={kobo ? tr("https://kobo.mon-organisation.org", "https://kobo.my-organisation.org") : tr("https://central.mon-organisation.org", "https://central.my-organisation.org")}
            value={server}
            disabled={disabled || loading}
            onChange={(event) => {
              setServer(event.target.value);
              reset();
            }}
          />
        </div>
      ) : null}
      {kobo ? (
        <div>
          <LabelWithHelp htmlFor="remote-token" help={HELP.connectors.koboToken}>
            {tr("Jeton d'API (API key)", "API key")}
          </LabelWithHelp>
          <Input
            id="remote-token"
            type="password"
            autoComplete="off"
            value={token}
            disabled={disabled || loading}
            onChange={(event) => {
              setToken(event.target.value);
              reset();
            }}
          />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <LabelWithHelp htmlFor="remote-email" help={HELP.connectors.odkAccount}>
              {tr("E-mail ODK Central", "ODK Central e-mail")}
            </LabelWithHelp>
            <Input
              id="remote-email"
              type="email"
              autoComplete="username"
              value={email}
              disabled={disabled || loading}
              onChange={(event) => {
                setEmail(event.target.value);
                reset();
              }}
            />
          </div>
          <div>
            <Label htmlFor="remote-password">{tr("Mot de passe", "Password")}</Label>
            <Input
              id="remote-password"
              type="password"
              autoComplete="current-password"
              value={password}
              disabled={disabled || loading}
              onChange={(event) => {
                setPassword(event.target.value);
                reset();
              }}
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" disabled={!ready || disabled || loading} tip={tr("Se connecter au serveur avec vos identifiants et lister les formulaires disponibles", "Connect to the server with your credentials and list the available forms")} onClick={() => void connect()}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <PlugZap className="size-4" />}
          {loading ? tr("Connexion…", "Connecting…") : forms ? tr("Actualiser la liste", "Refresh the list") : tr("Se connecter", "Connect")}
        </Button>
        {forms && !error ? (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5" aria-hidden />
            {tr("Connecté", "Connected")} · {forms.length} {tr("formulaire(s)", "form(s)")}
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}

      {forms && forms.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {tr(
            "Aucun formulaire déployé sur ce compte. Déployez le formulaire puis cliquez « Actualiser la liste ».",
            "No deployed form on this account. Deploy the form, then click “Refresh the list”.",
          )}
        </p>
      ) : null}
      {forms && forms.length > 0 ? (
        <div>
          <LabelWithHelp htmlFor="remote-form" help={HELP.connectors.form}>
            {tr("Formulaire à importer", "Form to import")}
          </LabelWithHelp>
          <select
            id="remote-form"
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
            value={formId}
            disabled={disabled}
            onChange={(event) => pickForm(event.target.value)}
          >
            {forms.map((form) => (
              <option key={form.id} value={form.id}>
                {form.name}
                {form.submissions !== null ? ` — ${formatNumber(form.submissions)} ${tr("soumission(s)", "submission(s)")}` : ""}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {kobo
          ? tr(
              "Le jeton n'est jamais enregistré. Seule l'adresse du serveur est mémorisée sur cet appareil.",
              "The token is never saved. Only the server address is remembered on this device.",
            )
          : tr(
              "Le mot de passe n'est jamais enregistré. Seuls l'adresse du serveur et l'e-mail sont mémorisés sur cet appareil.",
              "The password is never saved. Only the server address and the e-mail are remembered on this device.",
            )}
      </p>
    </div>
  );
}
