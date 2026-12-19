"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CameraOff, Loader2, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { tr } from "@/lib/i18n";
import { codeFromScan } from "@/lib/collect/access-link";

type Detector = (source: HTMLVideoElement, canvas: HTMLCanvasElement) => Promise<string | null>;

type BarcodeDetectorLike = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };

/**
 * Lecteur de QR code : `BarcodeDetector` du navigateur quand il existe (Android),
 * sinon décodage en JavaScript (jsQR, chargé seulement ici : iPhone, ordinateurs).
 */
async function createDetector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: { new (options: { formats: string[] }): BarcodeDetectorLike; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (Native) {
    const formats = (await Native.getSupportedFormats?.().catch(() => [])) ?? [];
    if (formats.includes("qr_code")) {
      const detector = new Native({ formats: ["qr_code"] });
      return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
    }
  }
  const { default: jsQR } = await import("jsqr");
  return async (video, canvas) => {
    // Image réduite (640 px au plus) : assez pour un QR code, rapide sur un vieux téléphone.
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context || !canvas.width) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

type State = "starting" | "scanning" | "denied" | "unavailable";

/** Fenêtre « Scanner un QR code » : appareil photo arrière, s'arrête dès qu'un code d'accès est lu. */
export function QrScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const ids = useId();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<State>("starting");
  const [wrongCode, setWrongCode] = useState(false);
  const done = useRef(onCode);
  useEffect(() => {
    done.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState("unavailable");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (error) {
        if (!stopped) setState(error instanceof DOMException && error.name === "NotAllowedError" ? "denied" : "unavailable");
        return;
      }
      if (stopped || !video.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const detect = await createDetector();
      setState("scanning");
      const tick = async () => {
        if (stopped || !video.current) return;
        try {
          const text = video.current.readyState >= 2 ? await detect(video.current, canvas) : null;
          if (text) {
            const code = codeFromScan(text);
            if (code) {
              stopped = true;
              stream?.getTracks().forEach((track) => track.stop());
              done.current(code);
              return;
            }
            setWrongCode(true);
          }
        } catch {
          // Image illisible : on réessaie à l'image suivante.
        }
        timer = window.setTimeout(() => void tick(), 200);
      };
      void tick();
    }

    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <Modal labelledBy={`${ids}-title`} onDismiss={onClose}>
      <Card className="w-[min(26rem,calc(100vw-2rem))] space-y-3 p-4 shadow-2xl">
        <h1 id={`${ids}-title`} className="flex items-center gap-2 text-base font-semibold">
          <ScanLine className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />
          {tr("Scanner le QR code d'accès", "Scan the access QR code")}
        </h1>
        {state === "denied" || state === "unavailable" ? (
          <p role="alert" className="flex gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
            <CameraOff className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {state === "denied"
                ? tr(
                    "Accès à l'appareil photo refusé. Autorisez-le dans les réglages du navigateur, ou saisissez le code à la main.",
                    "Camera access denied. Allow it in the browser settings, or type the code by hand.",
                  )
                : tr(
                    "Appareil photo indisponible sur cet appareil. Saisissez le code à la main, ou scannez le QR code avec l'application Appareil photo du téléphone.",
                    "No camera available on this device. Type the code by hand, or scan the QR code with the phone's Camera app.",
                  )}
            </span>
          </p>
        ) : (
          <>
            <div className="relative overflow-hidden rounded-xl bg-black">
              <video ref={video} className="aspect-square w-full object-cover" muted playsInline aria-label={tr("Image de l'appareil photo", "Camera view")} />
              <div aria-hidden className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/80 shadow-[0_0_0_999px_rgb(0_0_0/0.35)]" />
              {state === "starting" && (
                <div className="absolute inset-0 grid place-items-center text-white">
                  <Loader2 className="size-8 animate-spin" aria-hidden />
                </div>
              )}
            </div>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {wrongCode
                ? tr("Ce QR code n'est pas un code d'accès DataClira. Visez celui donné par votre superviseur.", "This QR code isn't a DataClira access code. Aim at the one from your supervisor.")
                : state === "starting"
                  ? tr("Ouverture de l'appareil photo…", "Opening the camera…")
                  : tr("Placez le QR code donné par votre superviseur dans le cadre.", "Place the QR code from your supervisor inside the frame.")}
            </p>
          </>
        )}
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            {tr("Fermer", "Close")}
          </Button>
        </div>
      </Card>
    </Modal>
  );
}
