import { useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { ClipboardPaste } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useDraft } from "@/hooks/use-draft";
import { submitFeedbackOnBehalf } from "@/lib/cascades.functions";
import type { CascadeRow } from "@/lib/queries";
import { withNetworkRetry } from "@/lib/send-retry";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function OwnerFeedbackForm({ cascade }: { cascade: CascadeRow }) {
  const [memberId, setMemberId] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section className="space-y-4 border-b pb-6">
      <h3 className="text-base text-primary">Record feedback on behalf of a manager</h3>
      <div className="max-w-lg space-y-2">
        <Label htmlFor="feedback-recipient">Feedback from</Label>
        <Select value={memberId} onValueChange={setMemberId} disabled={busy || cascade.cascade_recipients.length === 0}>
          <SelectTrigger id="feedback-recipient"><SelectValue placeholder="Select a recipient" /></SelectTrigger>
          <SelectContent>
            {cascade.cascade_recipients.map((r) => (
              <SelectItem key={r.member_id} value={r.member_id}>
                {r.org_members?.full_name ?? r.org_members?.email ?? "Recipient"}{r.org_members?.department ? ` · ${r.org_members.department}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {memberId && <FeedbackEntry key={`${cascade.id}-${memberId}`} cascade={cascade} memberId={memberId} busy={busy} setBusy={setBusy} />}
    </section>
  );
}

function FeedbackEntry({ cascade, memberId, busy, setBusy }: {
  cascade: CascadeRow;
  memberId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const submit = useServerFn(submitFeedbackOnBehalf);
  const key = `cadence-owner-feedback-${user?.id}-${cascade.org_id}-${cascade.id}-${memberId}`;
  const [feedback, setFeedback, clearFeedback] = useDraft(`${key}-feedback`, "");
  const [questions, setQuestions, clearQuestions] = useDraft(`${key}-questions`, "");
  const attempt = useRef<{ signature: string; id: string } | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !feedback.trim()) return;
    const signature = JSON.stringify([feedback.trim(), questions.trim()]);
    if (attempt.current?.signature !== signature) attempt.current = { signature, id: crypto.randomUUID() };
    const responseId = attempt.current.id;
    setBusy(true);
    try {
      await withNetworkRetry(() => submit({ data: {
        response_id: responseId, cascade_id: cascade.id, member_id: memberId,
        feedback: feedback.trim(), questions: questions.trim(),
      } }));
      setFeedback("");
      setQuestions("");
      clearFeedback();
      clearQuestions();
      attempt.current = null;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["cascade", cascade.id] }),
        qc.invalidateQueries({ queryKey: ["cascades", cascade.org_id] }),
      ]);
      toast.success("Feedback recorded on their behalf");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save feedback. Your text is still here.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="max-w-2xl space-y-4">
      <div className="space-y-2"><Label htmlFor="owner-feedback">Manager’s feedback</Label><Textarea id="owner-feedback" rows={5} maxLength={20000} required value={feedback} onChange={(e) => setFeedback(e.target.value)} disabled={busy} /></div>
      <div className="space-y-2"><Label htmlFor="owner-questions">Questions (optional)</Label><Textarea id="owner-questions" rows={2} maxLength={10000} value={questions} onChange={(e) => setQuestions(e.target.value)} disabled={busy} /></div>
      <Button type="submit" disabled={busy || !feedback.trim()}><ClipboardPaste /> {busy ? "Saving…" : "Save feedback"}</Button>
    </form>
  );
}