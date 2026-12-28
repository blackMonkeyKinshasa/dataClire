"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Lock, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { fmt } from "@/components/monitoring/ui";
import { replyTicket, supportError, ticketThread, type TicketMessage } from "@/lib/support/tickets";
import { tr } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Fil d'un ticket : demande initiale, réponses, et zone de réponse. Côté équipe
 * (`staff`), une case transforme la réponse en note interne, invisible pour l'auteur.
 */
export function TicketThread({
  ticketId,
  opening,
  staff = false,
  canReply = true,
  onReplied,
}: {
  ticketId: string;
  opening: { body: string; created_at: string; author?: string | null };
  staff?: boolean;
  canReply?: boolean;
  onReplied?: () => void;
}) {
  const id = useId();
  const [messages, setMessages] = useState<TicketMessage[] | null>(null);
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => setMessages(await ticketThread(ticketId)), [ticketId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    setPending(true);
    const { error } = await replyTicket(ticketId, body, staff && internal);
    setPending(false);
    if (error) {
      toast.error(supportError(error));
      return;
    }
    toast.success(staff && internal ? tr("Note interne ajoutée.", "Internal note added.") : tr("Réponse envoyée.", "Reply sent."));
    setBody("");
    setInternal(false);
    await load();
    onReplied?.();
  }

  return (
    <div className="space-y-3">
      <ol className="space-y-2" aria-label={tr("Échanges", "Messages")}>
        <li className="rounded-lg border border-transparent bg-muted/50 p-3 text-sm">
          <p className="mb-1 text-xs text-muted-foreground">
            {opening.author ?? tr("Demande", "Request")} · {fmt.date(opening.created_at)}
          </p>
          <p className="whitespace-pre-line">{opening.body}</p>
        </li>
        {(messages ?? []).map((message) => (
          <li
            key={message.id}
            className={cn(
              "rounded-lg border p-3 text-sm",
              message.internal
                ? "border-dashed border-amber-600/50 bg-amber-500/5"
                : message.from_staff
                  ? "border-cyan-600/30 bg-cyan-500/5"
                  : "border-transparent bg-muted/50",
            )}
          >
            <p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
              {message.internal ? <Lock className="size-3" aria-hidden /> : null}
              {message.internal
                ? tr("Note interne", "Internal note")
                : message.from_staff
                  ? message.author_name
                    ? tr(`${message.author_name}, équipe DataClira`, `${message.author_name}, DataClira team`)
                    : tr("Équipe DataClira", "DataClira team")
                  : (message.author_name ?? tr("Vous", "You"))}
              {" · "}
              {fmt.date(message.created_at)}
            </p>
            <p className="whitespace-pre-line">{message.body}</p>
          </li>
        ))}
      </ol>
      {canReply ? (
        <form onSubmit={submit} className="space-y-2">
          <Label htmlFor={`${id}-reply`}>{staff && internal ? tr("Note interne", "Internal note") : tr("Votre réponse", "Your reply")}</Label>
          <Textarea id={`${id}-reply`} rows={3} maxLength={5000} value={body} onChange={(event) => setBody(event.target.value)} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {staff ? (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} className="size-4 accent-cyan-700" />
                {tr("Note interne (invisible pour l'auteur)", "Internal note (hidden from the author)")}
              </label>
            ) : (
              <span />
            )}
            <Button type="submit" size="sm" disabled={pending || !body.trim()}>
              <Send aria-hidden />
              {pending ? tr("Envoi…", "Sending…") : staff && internal ? tr("Ajouter la note", "Add note") : tr("Répondre", "Reply")}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
