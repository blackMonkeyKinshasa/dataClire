"use client";

import { useSyncExternalStore } from "react";
import { DismissibleHint } from "@/components/ui/dismissible-hint";
import { Smartphone } from "lucide-react";
import { QrCode } from "@/components/ui/qr-code";
import { useCollectMode } from "@/components/collect/collect-api";
import { CollapsibleCard } from "@/components/ui/collapsible";
import { tr } from "@/lib/i18n";

const noop = () => () => undefined;

/** Adresse à ouvrir sur le téléphone des enquêteurs. */
export function FieldLinkCard() {
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const cloud = useCollectMode() === "cloud";
  const local = !cloud && /localhost|127\.0\.0\.1/.test(origin);
  return (
    <CollapsibleCard
      storageKey="collect:field-link"
      name={tr("l'application des enquêteurs", "the enumerator app")}
      defaultOpen={false}
      icon={Smartphone}
      title={
        <h2 className="text-base font-semibold">
          {tr("Application des enquêteurs", "Enumerator app")}
        </h2>
      }
      summary={origin ? <span className="font-mono">{origin}/collect</span> : null}
      className="text-sm"
    >
      <p>
        {tr("Sur le téléphone, ouvrir :", "On the phone, open:")}{" "}
        <span className="font-mono font-semibold">{origin ? `${origin}/collect` : "/collect"}</span>
      </p>
      {origin && (
        <figure className="flex flex-wrap items-center gap-4">
          <QrCode
            value={`${origin}/collect`}
            label={tr(`QR code de l'adresse ${origin}/collect`, `QR code for ${origin}/collect`)}
          />
          <figcaption className="max-w-56 text-muted-foreground">
            {tr(
              "Ou scanner ce code avec l'appareil photo du téléphone : l'application s'ouvre directement.",
              "Or scan this code with the phone's camera: the app opens directly.",
            )}
          </figcaption>
        </figure>
      )}
      <DismissibleHint id="collect-field-install" variant="inline">
        {tr(
          "Puis « Ajouter à l'écran d'accueil » : l'application s'installe comme une appli (PWA) et fonctionne sans réseau. L'enquêteur se connecte avec son code d'accès.",
          "Then “Add to home screen”: it installs like an app (PWA) and works without network. The enumerator signs in with their access code.",
        )}
      </DismissibleHint>
      {cloud && (
        <DismissibleHint id="collect-field-cloud" variant="inline">
          {tr(
            "Les fiches arrivent directement sur le cloud du projet, depuis n'importe quel réseau (données mobiles ou Wi-Fi).",
            "Records go straight to the project's cloud, from any network (mobile data or Wi-Fi).",
          )}
        </DismissibleHint>
      )}
      {local && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs">
          {tr(
            "Test local : « localhost » ne marche pas depuis un téléphone. Lancez l'application avec « npm run dev:lan » et ouvrez l'adresse IP de cet ordinateur sur le même Wi-Fi (voir docs/COLLECTE.md).",
            "Local test: “localhost” does not work from a phone. Start the app with “npm run dev:lan” and open this computer's IP address on the same Wi-Fi (see docs/COLLECTE.md).",
          )}
        </p>
      )}
    </CollapsibleCard>
  );
}
