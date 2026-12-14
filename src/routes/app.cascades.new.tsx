import { AudiencePicker, audienceFromCascade, audienceMembers, audienceToRow, type AudienceValue } from "@/components/audience-picker";
import { sendWithRetry, withNetworkRetry } from "@/lib/send-retry";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { Paperclip, Plus, Send, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/hooks/use-org";
import { attachmentsQuery, cascadeQuery, membersQuery } from "@/lib/queries";
import { draftTalkingPoints, rewritePlain, sendCascade } from "@/lib/cascades.functions";
import { PageHeader } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/app/cascades/new")({
  validateSearch: z.object({ id: z.string().uuid().optional() }),
  head: () => ({ meta: [
    { title: "New cascade — Cadence" },
    { name: "description", content: "Compose a Cadence cascade, choose recipients, and save or send your announcement." },
    { property: "og:title", content: "New cascade — Cadence" },
    { property: "og:description", content: "Write an announcement and choose its audience in Cadence." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Editor,
});

function Editor() {
  const org = useCurrentOrg();
  const { id } = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Once a new cascade is saved, remember it so a retry updates it instead of creating a copy.
  const [savedId, setSavedId] = useState<string | undefined>(undefined);
  const editId = id ?? savedId;
  const existing = useQuery({ ...cascadeQuery(id ?? "none"), enabled: !!id });
  const existingFiles = useQuery({ ...attachmentsQuery(editId ?? "none"), enabled: !!editId });
  const members = useQuery(membersQuery(org.org_id));
  const send = useServerFn(sendCascade);
  const aiPoints = useServerFn(draftTalkingPoints);
  const aiRewrite = useServerFn(rewritePlain);

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [points, setPoints] = useState<string[]>([]);
  const [deadline, setDeadline] = useState("");
  const [aud, setAud] = useState<AudienceValue>({ mode: "all", depts: [], picked: [] });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const c = existing.data;
    if (!c) return;
    setTitle(c.title);
    setMessage(c.message);
    setPoints(c.talking_points ?? []);
    setDeadline(c.deadline ?? "");
    setAud(audienceFromCascade(c));
  }, [existing.data]);

  const recipientCount = audienceMembers(members.data ?? [], aud).length;

  async function save(andSend: boolean) {
    if (!title.trim() || message.trim().length < 10) { toast.error("Add a title and a message of at least 10 characters."); return; }
    setBusy(andSend ? "send" : "save");
    try {
      const row = {
        org_id: org.org_id,
        title: title.trim(),
        message: message.trim(),
        talking_points: points.map((p) => p.trim()).filter(Boolean),
        deadline: deadline || null,
        ...audienceToRow(aud),
      };
      let cid = editId;
      if (cid) {
        const { error } = await supabase.from("cascades").update(row).eq("id", cid);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("cascades").insert({ ...row, created_by: (await supabase.auth.getUser()).data.user?.id ?? null }).select("id").single();
        if (error) throw error;
        cid = data.id;
        setSavedId(cid);
      }
      for (const f of files) {
        const path = `${org.org_id}/${cid}/${Date.now()}-${f.name.replace(/[^\w.\-]/g, "_")}`;
        const { error: upErr } = await supabase.storage.from("attachments").upload(path, f);
        if (upErr) throw upErr;
        await supabase.from("cascade_attachments").insert({ cascade_id: cid!, org_id: org.org_id, file_path: path, file_name: f.name });
      }
      setFiles([]);
      if (andSend) {
        try {
          const r = await sendWithRetry(() => send({ data: { cascade_id: cid! } }));
          toast.success(r.recipients == null ? "Sent" : `Sent to ${r.recipients} ${r.recipients === 1 ? "person" : "people"}`);
        } catch (e) {
          // The draft is safe; take them to it so they can press Send again.
          toast.error(`Saved as a draft, but it wasn't sent. ${e instanceof Error ? e.message : ""}`.trim());
        }
      } else toast.success("Draft saved");
      qc.invalidateQueries({ queryKey: ["cascades"] });
      qc.invalidateQueries({ queryKey: ["cascade", cid] });
      navigate({ to: "/app/cascades/$id", params: { id: cid! } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(null);
    }
  }

  async function rewrite() {
    setBusy("rewrite");
    try {
      const r = await withNetworkRetry(() => aiRewrite({ data: { org_id: org.org_id, message } }));
      setMessage(r.message);
      toast.success("Rewritten in plain language");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI failed");
    } finally {
      setBusy(null);
    }
  }
  async function genPoints() {
    setBusy("points");
    try {
      const r = await withNetworkRetry(() => aiPoints({ data: { org_id: org.org_id, title, message } }));
      setPoints(r.points);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI failed");
    } finally {
      setBusy(null);
    }
  }

  async function removeExisting(fid: string, path: string) {
    await supabase.storage.from("attachments").remove([path]);
    await supabase.from("cascade_attachments").delete().eq("id", fid);
    existingFiles.refetch();
  }

  return (
    <>
      <PageHeader title={id ? "Edit draft" : "New cascade"} subtitle="Write it once. Send now or save it and send later, to all managers or just the people you pick." />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5 rounded-xl border bg-card p-6 shadow-soft">
          <div><Label htmlFor="t">Title</Label><Input id="t" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. New benefits enrollment window" /></div>
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="m">Message</Label>
              <Button size="sm" variant="ghost" onClick={rewrite} disabled={message.length < 10 || !!busy}><Wand2 /> {busy === "rewrite" ? "Rewriting…" : "Make it plainer"}</Button>
            </div>
            <Textarea id="m" rows={10} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What do teams need to know, and why?" />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <Label>Talking points for managers</Label>
              <Button size="sm" variant="ghost" onClick={genPoints} disabled={message.length < 10 || !!busy}><Sparkles /> {busy === "points" ? "Drafting…" : "Draft with AI"}</Button>
            </div>
            <div className="mt-2 space-y-2">
              {points.map((p, i) => (
                <div key={i} className="flex gap-2">
                  <Input value={p} onChange={(e) => setPoints(points.map((x, j) => (j === i ? e.target.value : x)))} />
                  <Button size="icon" variant="ghost" onClick={() => setPoints(points.filter((_, j) => j !== i))}><X /></Button>
                </div>
              ))}
              <Button size="sm" variant="outline" onClick={() => setPoints([...points, ""])}><Plus /> Add point</Button>
            </div>
          </div>
          <div>
            <Label>Attachments</Label>
            <div className="mt-2 space-y-2">
              {(existingFiles.data ?? []).map((f) => (
                <div key={f.id} className="flex items-center justify-between rounded-md bg-secondary px-3 py-2 text-sm">
                  <span className="truncate"><Paperclip className="mr-2 inline h-4 w-4" />{f.file_name}</span>
                  <Button size="icon" variant="ghost" onClick={() => removeExisting(f.id, f.file_path)}><Trash2 /></Button>
                </div>
              ))}
              {files.map((f, i) => (
                <div key={i} className="flex items-center justify-between rounded-md bg-secondary px-3 py-2 text-sm">
                  <span className="truncate"><Paperclip className="mr-2 inline h-4 w-4" />{f.name}</span>
                  <Button size="icon" variant="ghost" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X /></Button>
                </div>
              ))}
              <Input type="file" multiple onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])]); e.target.value = ""; }} />
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div className="space-y-4 rounded-xl border bg-card p-6 shadow-soft">
            <div><Label htmlFor="d">Share by</Label><Input id="d" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
            <div>
              <Label>Who gets it</Label>
              <div className="mt-2"><AudiencePicker members={members.data ?? []} value={aud} onChange={setAud} /></div>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Button onClick={() => save(true)} disabled={!!busy || recipientCount === 0}><Send /> {busy === "send" ? "Sending…" : "Save & send"}</Button>
            <Button variant="outline" onClick={() => save(false)} disabled={!!busy}>{busy === "save" ? "Saving…" : "Save draft"}</Button>
          </div>
        </div>
      </div>
    </>
  );
}
