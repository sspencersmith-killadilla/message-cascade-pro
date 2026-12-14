import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { MailCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Password-free sign-in. Admins share this link; each person proves who they
// are by opening the one-time link sent to their own inbox.
export const Route = createFileRoute("/join")({
  validateSearch: z.object({ org: z.string().max(80).optional() }),
  head: () => ({
    meta: [
      { title: "Sign in without a password — Cadence" },
      { name: "description", content: "Enter your work email and Cadence emails you a one-click sign-in link. No password needed." },
      { property: "og:title", content: "Sign in without a password — Cadence" },
      { property: "og:description", content: "Enter your work email and get a one-click sign-in link." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Join,
});

function Join() {
  const { org } = Route.useSearch();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (user) navigate({ to: "/app" });
  }, [user, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const address = email.trim().toLowerCase();
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { emailRedirectTo: `${window.location.origin}/join`, shouldCreateUser: true },
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setSentTo(address);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-soft px-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-8 shadow-soft">
        <Brand className="mb-6 justify-center" />
        {sentTo ? (
          <div className="text-center">
            <MailCheck className="mx-auto h-10 w-10 text-highlight" />
            <h1 className="mt-3 text-2xl text-primary">Check your email</h1>
            <p className="mt-3 text-sm text-muted-foreground">We sent a sign-in link to <strong className="text-foreground">{sentTo}</strong>. Open it on this device and you're in. The link works once and expires after an hour.</p>
            <Button variant="ghost" className="mt-4" onClick={() => setSentTo(null)}>Use a different email</Button>
          </div>
        ) : (
          <>
            <h1 className="text-center text-2xl text-primary">{org ? `Join ${org} on Cadence` : "Sign in to Cadence"}</h1>
            <p className="mt-3 mb-5 text-center text-sm text-muted-foreground">No password needed. Enter your work email and we'll send you a one-click sign-in link.</p>
            <form onSubmit={submit} className="space-y-3">
              <div><Label htmlFor="email">Work email</Label><Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
              <Button type="submit" className="w-full" disabled={busy}>{busy ? "Sending…" : "Email me a sign-in link"}</Button>
            </form>
            <p className="mt-4 text-center text-sm text-muted-foreground">
              Prefer a password? <Link to="/login" className="font-medium text-highlight hover:underline">Sign in here</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
