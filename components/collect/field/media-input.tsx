"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Check, Eraser, FileUp, ImagePlus, Loader2, Mic, PenLine, Square, Undo2, Video, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getMedia, type LocalMedia } from "@/lib/collect/client/db";
import { discardMedia, MediaError, storeMedia } from "@/lib/collect/client/media";
import { MEDIA_RULES, type MediaType, type Question } from "@/lib/collect/form";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const bigButton = "h-14 w-full text-base";

function sizeLabel(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

function errorMessage(error: unknown, type: MediaType) {
  const code = error instanceof MediaError ? error.message : "";
  const mb = Math.round(MEDIA_RULES[type].maxBytes / 1024 / 1024);
  if (code === "too_large") return tr(`Fichier trop lourd (${mb} Mo au plus).`, `File too large (${mb} MB max).`);
  if (code === "bad_type") return tr("Format de fichier non accepté pour cette question.", "File format not accepted for this question.");
  if (code === "empty") return tr("Fichier vide.", "Empty file.");
  return tr("Fichier illisible : réessayez.", "Unreadable file: try again.");
}

/**
 * Saisie d'un fichier joint (ADR 0034). Le fichier est gardé sur le téléphone avant que
 * son nom n'entre dans la réponse ; il part après la fiche.
 */
export function MediaInput({
  question,
  value,
  recordId,
  onChange,
  describedBy,
}: {
  question: Question & { type: MediaType };
  value: string | null;
  /** Fiche en cours ; absent : correction à distance, le fichier ne se remplace pas ici. */
  recordId?: string;
  onChange: (value: string | null) => void;
  describedBy?: string;
}) {
  const [media, setMedia] = useState<LocalMedia | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [redraw, setRedraw] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!value || !recordId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMedia(null);
      return;
    }
    void getMedia(recordId, value).then((item) => alive && setMedia(item));
    return () => {
      alive = false;
    };
  }, [recordId, value]);

  const accept = useCallback(
    async (blob: Blob, name = "") => {
      if (!recordId) return;
      setBusy(true);
      setError(null);
      try {
        const previous = value;
        const stored = await storeMedia(recordId, question, blob, name);
        onChange(stored.fileName);
        await discardMedia(recordId, previous);
      } catch (problem) {
        setError(errorMessage(problem, question.type));
      } finally {
        setBusy(false);
      }
    },
    [onChange, question, recordId, value],
  );

  async function clear() {
    if (recordId) await discardMedia(recordId, value);
    onChange(null);
  }

  if (!recordId) {
    return (
      <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground" aria-describedby={describedBy}>
        {value
          ? tr(
              "Fichier joint déjà envoyé. Pour le remplacer, corrigez la fiche depuis « Envoyées ».",
              "Attached file already sent. To replace it, correct the record from “Sent”.",
            )
          : tr("Pour joindre un fichier, corrigez la fiche depuis « Envoyées ».", "To attach a file, correct the record from “Sent”.")}
      </p>
    );
  }

  const preview = value ? <MediaPreview type={question.type} media={media} fileName={value} /> : null;
  return (
    <div className="space-y-3" aria-describedby={describedBy} data-testid={`media-${question.name}`}>
      {preview}
      {question.type === "photo" && <PhotoCapture busy={busy} replacing={!!value} onFile={accept} />}
      {(question.type === "signature" || question.type === "drawing") &&
        (value && !redraw ? (
          <Button type="button" variant="outline" className={bigButton} onClick={() => setRedraw(true)}>
            <PenLine className="size-5" aria-hidden />
            {question.type === "signature" ? tr("Signer à nouveau", "Sign again") : tr("Dessiner à nouveau", "Draw again")}
          </Button>
        ) : (
          <DrawPad
            key={value ?? "empty"}
            mode={question.type}
            busy={busy}
            replacing={!!value}
            label={question.label}
            onDone={(blob) => {
              setRedraw(false);
              return accept(blob);
            }}
          />
        ))}
      {question.type === "annotate" && <AnnotateCapture busy={busy} replacing={!!value} label={question.label} onDone={(blob) => accept(blob)} />}
      {question.type === "audio" && <AudioCapture busy={busy} replacing={!!value} onFile={accept} />}
      {question.type === "video" && <VideoCapture busy={busy} replacing={!!value} onFile={accept} />}
      {question.type === "file" && <FileCapture busy={busy} replacing={!!value} onFile={accept} />}
      {busy && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {tr("Enregistrement du fichier sur le téléphone…", "Saving the file on the phone…")}
        </p>
      )}
      {error && (
        <p className="text-sm text-rose-700 dark:text-rose-400" role="alert">
          {error}
        </p>
      )}
      {value && !question.required && (
        <Button type="button" variant="ghost" size="sm" onClick={() => void clear()}>
          <X className="size-4" aria-hidden />
          {tr("Retirer le fichier", "Remove the file")}
        </Button>
      )}
    </div>
  );
}

function useObjectUrl(blob: Blob | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

function MediaPreview({ type, media, fileName }: { type: MediaType; media: LocalMedia | null | undefined; fileName: string }) {
  const url = useObjectUrl(media?.blob);
  if (media === undefined) return null;
  const caption = (
    <p className="flex items-center gap-1.5 text-sm">
      <Check className="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden />
      <span className="font-semibold">{tr("Fichier joint", "File attached")}</span>
      {media ? <span className="text-muted-foreground">· {sizeLabel(media.size)}</span> : null}
    </p>
  );
  if (!media || !url)
    return (
      <div className="rounded-lg border border-border bg-card p-3" data-testid="media-preview">
        {caption}
        <p className="mt-1 font-mono text-xs text-muted-foreground">{fileName}</p>
      </div>
    );
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-3" data-testid="media-preview">
      {type === "photo" || type === "annotate" || type === "signature" || type === "drawing" || (type === "file" && media.mime.startsWith("image/")) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={tr("Aperçu du fichier joint", "Attached file preview")}
          className={cn("max-h-64 w-full rounded object-contain", (type === "signature" || type === "drawing") && "bg-white")}
        />
      ) : type === "audio" ? (
        <audio controls src={url} className="w-full" />
      ) : type === "video" ? (
        <video controls src={url} className="max-h-64 w-full rounded" playsInline />
      ) : null}
      {caption}
    </div>
  );
}

/** Bouton-fichier natif : appareil photo, caméra, micro ou galerie selon `accept` et `capture`. */
function PickButton({
  icon,
  label,
  accept,
  capture,
  busy,
  outline,
  onFile,
}: {
  icon: ReactNode;
  label: string;
  accept: string;
  capture?: "environment" | "user";
  busy: boolean;
  outline?: boolean;
  onFile: (file: Blob, name: string) => void;
}) {
  return (
    <label
      className={cn(
        "flex min-h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-base font-semibold focus-within:ring-2 focus-within:ring-ring",
        outline ? "border border-border bg-soft hover:bg-soft-hover" : "bg-primary text-primary-foreground hover:bg-primary/85",
        busy && "pointer-events-none opacity-60",
      )}
    >
      {icon}
      {label}
      <input
        type="file"
        accept={accept}
        {...(capture ? { capture } : {})}
        className="sr-only"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file, file.name);
        }}
      />
    </label>
  );
}

function PhotoCapture({ busy, replacing, onFile }: { busy: boolean; replacing: boolean; onFile: (blob: Blob, name: string) => void }) {
  return (
    <div className="grid gap-2 @xl:grid-cols-2">
      <PickButton
        icon={<Camera className="size-5" aria-hidden />}
        label={replacing ? tr("Reprendre la photo", "Retake the photo") : tr("Prendre une photo", "Take a photo")}
        accept="image/*"
        capture="environment"
        busy={busy}
        onFile={onFile}
      />
      <PickButton
        icon={<ImagePlus className="size-5" aria-hidden />}
        label={tr("Choisir dans la galerie", "Pick from the gallery")}
        accept="image/*"
        busy={busy}
        outline
        onFile={onFile}
      />
    </div>
  );
}

function VideoCapture({ busy, replacing, onFile }: { busy: boolean; replacing: boolean; onFile: (blob: Blob, name: string) => void }) {
  return (
    <div className="grid gap-2 @xl:grid-cols-2">
      <PickButton
        icon={<Video className="size-5" aria-hidden />}
        label={replacing ? tr("Filmer à nouveau", "Film again") : tr("Filmer une vidéo", "Record a video")}
        accept="video/*"
        capture="environment"
        busy={busy}
        onFile={onFile}
      />
      <PickButton
        icon={<FileUp className="size-5" aria-hidden />}
        label={tr("Choisir une vidéo", "Pick a video")}
        accept="video/*"
        busy={busy}
        outline
        onFile={onFile}
      />
      <p className="text-xs text-muted-foreground @xl:col-span-2">
        {tr(
          `Une vidéo courte : ${Math.round(MEDIA_RULES.video.maxBytes / 1024 / 1024)} Mo au plus.`,
          `A short video: ${Math.round(MEDIA_RULES.video.maxBytes / 1024 / 1024)} MB max.`,
        )}
      </p>
    </div>
  );
}

function FileCapture({ busy, replacing, onFile }: { busy: boolean; replacing: boolean; onFile: (blob: Blob, name: string) => void }) {
  const accept = Object.keys(MEDIA_RULES.file.types)
    .map((ext) => `.${ext}`)
    .concat(".jpeg")
    .join(",");
  return (
    <PickButton
      icon={<FileUp className="size-5" aria-hidden />}
      label={replacing ? tr("Remplacer le fichier", "Replace the file") : tr("Joindre un fichier", "Attach a file")}
      accept={accept}
      busy={busy}
      onFile={onFile}
    />
  );
}

/** Enregistrement par le micro (MediaRecorder), ou l'enregistreur du téléphone en secours. */
function AudioCapture({ busy, replacing, onFile }: { busy: boolean; replacing: boolean; onFile: (blob: Blob, name: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | null>(null);
  const canRecord = typeof window !== "undefined" && window.isSecureContext && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

  useEffect(
    () => () => {
      if (timer.current) window.clearInterval(timer.current);
      recorder.current?.stream.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function start() {
    setProblem(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"].find((item) => MediaRecorder.isTypeSupported(item));
      // Débit modeste : la voix reste claire, 20 minutes tiennent sous la limite.
      const next = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 64_000 });
      const chunks: Blob[] = [];
      next.ondataavailable = (event) => event.data.size && chunks.push(event.data);
      next.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (timer.current) window.clearInterval(timer.current);
        setRecording(false);
        const blob = new Blob(chunks, { type: (next.mimeType || type || "audio/webm").split(";")[0] });
        if (blob.size) onFile(blob, "");
      };
      recorder.current = next;
      next.start(1000);
      setSeconds(0);
      setRecording(true);
      timer.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      setProblem(
        tr(
          "Micro refusé ou indisponible : autorisez le micro pour ce site, ou utilisez l'enregistreur du téléphone.",
          "Microphone refused or unavailable: allow the microphone for this site, or use the phone's recorder.",
        ),
      );
    }
  }

  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="grid gap-2 @xl:grid-cols-2">
      {canRecord &&
        (recording ? (
          <Button type="button" variant="destructive" className={bigButton} onClick={() => recorder.current?.stop()}>
            <Square className="size-5" aria-hidden />
            {tr(`Arrêter l'enregistrement (${clock})`, `Stop recording (${clock})`)}
          </Button>
        ) : (
          <Button type="button" className={bigButton} disabled={busy} onClick={() => void start()}>
            <Mic className="size-5" aria-hidden />
            {replacing ? tr("Enregistrer à nouveau", "Record again") : tr("Enregistrer avec le micro", "Record with the microphone")}
          </Button>
        ))}
      {!recording && (
        <PickButton
          icon={<FileUp className="size-5" aria-hidden />}
          label={canRecord ? tr("Choisir un fichier son", "Pick a sound file") : tr("Enregistrer un son", "Record a sound")}
          accept="audio/*"
          {...(canRecord ? {} : { capture: "user" as const })}
          busy={busy}
          outline={canRecord}
          onFile={onFile}
        />
      )}
      {recording && (
        <p className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-400" role="status">
          <span className="size-2.5 animate-pulse rounded-full bg-rose-600" aria-hidden />
          {tr("Enregistrement en cours", "Recording")} · {clock}
        </p>
      )}
      {problem && <p className="text-sm text-rose-700 dark:text-rose-400 @xl:col-span-2">{problem}</p>}
    </div>
  );
}

type Stroke = { color: string; width: number; points: Array<[number, number]> };

const INKS = [
  { color: "#111827", label: () => tr("Noir", "Black") },
  { color: "#dc2626", label: () => tr("Rouge", "Red") },
  { color: "#2563eb", label: () => tr("Bleu", "Blue") },
  { color: "#16a34a", label: () => tr("Vert", "Green") },
];

/**
 * Zone de dessin au doigt : signature, dessin libre, ou annotation d'une photo (fond).
 * Les traits sont gardés en coordonnées relatives : l'image finale garde sa résolution
 * quelle que soit la taille de l'écran.
 */
function DrawPad({
  mode,
  background,
  busy,
  replacing,
  label,
  onDone,
}: {
  mode: "signature" | "drawing" | "annotate";
  background?: ImageBitmap;
  busy: boolean;
  replacing: boolean;
  label: string;
  onDone: (blob: Blob) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const [ink, setInk] = useState(mode === "annotate" ? INKS[1].color : INKS[0].color);
  // Taille finale de l'image : signature large et basse ; dessin et photo plus grands.
  const out = background
    ? fitSize(background.width, background.height, 1600)
    : mode === "signature"
      ? { width: 1200, height: 450 }
      : { width: 1200, height: 900 };
  const lineWidth = mode === "signature" ? 6 : mode === "annotate" ? Math.max(6, Math.round(out.width / 200)) : 8;

  const paint = useCallback(
    (target: HTMLCanvasElement, list: Stroke[]) => {
      const context = target.getContext("2d");
      if (!context) return;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, target.width, target.height);
      if (background) context.drawImage(background, 0, 0, target.width, target.height);
      context.lineCap = "round";
      context.lineJoin = "round";
      for (const stroke of list) {
        context.strokeStyle = stroke.color;
        context.lineWidth = stroke.width * (target.width / out.width);
        context.beginPath();
        stroke.points.forEach(([x, y], index) =>
          index ? context.lineTo(x * target.width, y * target.height) : context.moveTo(x * target.width, y * target.height),
        );
        if (stroke.points.length === 1) context.lineTo(stroke.points[0][0] * target.width + 0.1, stroke.points[0][1] * target.height);
        context.stroke();
      }
    },
    [background, out.width],
  );

  useEffect(() => {
    if (canvas.current) paint(canvas.current, strokes);
  }, [paint, strokes]);

  function point(event: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))];
  }

  function down(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    current.current = { color: ink, width: lineWidth, points: [point(event)] };
    setStrokes((list) => [...list, current.current!]);
  }

  function move(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!current.current) return;
    current.current.points.push(point(event));
    if (canvas.current) paint(canvas.current, strokes.slice(0, -1).concat(current.current));
  }

  function up() {
    if (!current.current) return;
    const done = current.current;
    current.current = null;
    setStrokes((list) => [...list.slice(0, -1), { ...done, points: [...done.points] }]);
  }

  async function validate() {
    const target = document.createElement("canvas");
    target.width = out.width;
    target.height = out.height;
    paint(target, strokes);
    const blob = await new Promise<Blob | null>((resolve) => target.toBlob(resolve, mode === "annotate" ? "image/jpeg" : "image/png", 0.85));
    if (blob) onDone(blob);
    else toast.error(tr("Image impossible à créer : réessayez.", "Could not create the image: try again."));
  }

  const name =
    mode === "signature"
      ? tr(`Zone de signature : ${label}`, `Signature area: ${label}`)
      : mode === "annotate"
        ? tr(`Photo à annoter : ${label}`, `Photo to annotate: ${label}`)
        : tr(`Zone de dessin : ${label}`, `Drawing area: ${label}`);
  return (
    <div className="space-y-2">
      {mode !== "signature" && (
        <div role="radiogroup" aria-label={tr("Couleur du trait", "Stroke colour")} className="flex flex-wrap gap-2">
          {INKS.map((item) => (
            <label
              key={item.color}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm",
                ink === item.color ? "border-cyan-600 bg-cyan-500/15 font-semibold" : "border-input bg-card",
              )}
            >
              <input type="radio" className="sr-only" name={`ink-${mode}`} checked={ink === item.color} onChange={() => setInk(item.color)} />
              <span className="size-4 rounded-full border border-black/20" style={{ background: item.color }} aria-hidden />
              {item.label()}
            </label>
          ))}
        </div>
      )}
      <canvas
        ref={canvas}
        width={Math.round(out.width / 2)}
        height={Math.round(out.height / 2)}
        role="img"
        aria-label={name}
        className={cn("block w-full touch-none rounded-lg border-2 border-dashed border-input bg-white", mode === "signature" && "aspect-[8/3]")}
        style={{ aspectRatio: `${out.width} / ${out.height}` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        data-testid="draw-pad"
      />
      <p className="text-xs text-muted-foreground">
        {mode === "signature"
          ? tr("Signez au doigt dans le cadre, puis validez.", "Sign with your finger inside the frame, then confirm.")
          : mode === "annotate"
            ? tr("Entourez ou dessinez sur la photo, puis validez.", "Circle or draw on the photo, then confirm.")
            : tr("Dessinez au doigt dans le cadre, puis validez.", "Draw with your finger inside the frame, then confirm.")}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="min-h-11" disabled={!strokes.length} onClick={() => setStrokes((list) => list.slice(0, -1))}>
          <Undo2 className="size-4" aria-hidden />
          {tr("Annuler le trait", "Undo stroke")}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={!strokes.length} onClick={() => setStrokes([])}>
          <Eraser className="size-4" aria-hidden />
          {tr("Tout effacer", "Clear all")}
        </Button>
        <Button
          type="button"
          className="col-span-2 min-h-12 text-base"
          disabled={busy || (!strokes.length && mode !== "annotate")}
          onClick={() => void validate()}
        >
          <Check className="size-4" aria-hidden />
          {mode === "signature"
            ? replacing
              ? tr("Remplacer la signature", "Replace the signature")
              : tr("Valider la signature", "Confirm the signature")
            : mode === "annotate"
              ? tr("Valider la photo annotée", "Confirm the annotated photo")
              : replacing
                ? tr("Remplacer le dessin", "Replace the drawing")
                : tr("Valider le dessin", "Confirm the drawing")}
        </Button>
      </div>
    </div>
  );
}

function fitSize(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Photo prise ou choisie, puis annotée au doigt avant d'être gardée. */
function AnnotateCapture({ busy, replacing, label, onDone }: { busy: boolean; replacing: boolean; label: string; onDone: (blob: Blob) => void }) {
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => () => photo?.close(), [photo]);

  async function load(file: Blob) {
    setProblem(null);
    try {
      setPhoto(await createImageBitmap(file, { imageOrientation: "from-image" }));
    } catch {
      setProblem(tr("Photo illisible : reprenez-la, ou choisissez une image JPEG ou PNG.", "Unreadable photo: take it again, or choose a JPEG or PNG image."));
    }
  }

  if (photo)
    return (
      <div className="space-y-2">
        <DrawPad
          mode="annotate"
          background={photo}
          busy={busy}
          replacing={replacing}
          label={label}
          onDone={(blob) => {
            onDone(blob);
            setPhoto(null);
          }}
        />
        <Button type="button" variant="ghost" size="sm" onClick={() => setPhoto(null)}>
          {tr("Changer de photo", "Change the photo")}
        </Button>
      </div>
    );
  return (
    <div className="space-y-2">
      <PhotoCapture busy={busy} replacing={replacing} onFile={(blob) => void load(blob)} />
      {problem && <p className="text-sm text-rose-700 dark:text-rose-400">{problem}</p>}
    </div>
  );
}
