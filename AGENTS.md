<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Cadence architecture
- Multi-tenant: every app table carries `org_id`; RLS uses `is_org_member` / `is_org_admin` security-definer functions. Why: one copy serves many private organizations.
- Org roles live in `org_members.role` (owner/admin/manager/member), never on profiles; invites are `org_members` rows with `user_id` null, claimed by email on signup or via `claim_my_invites()`. Why: avoids privilege escalation and a separate invite table.
- Pure business rules (overdue, reminders, completion %, import validation) live in `src/lib/cadence.ts` with tests in `src/test/cadence-rules.test.ts`. Why: shared by UI, server functions and the cron route.
- A cascade's audience is stored on the cascade row (departments or hand-picked member ids) and resolved at send time; `resolveAudience` in `src/lib/cadence.ts` is the rule and `sendCascade` must mirror it. Why: drafts can be sent later and the server, not the browser, decides who receives.
- Every client call to a server function goes through `withNetworkRetry` (`sendCascade` through `sendWithRetry`) in `src/lib/send-retry.ts`. Why: a dropped connection must retry, not surface as "Failed to fetch" or create duplicate drafts.
- Shareable sign-in links come from `joinLink` in `src/lib/join-link.ts` and point at `/join` (emailed one-time link, no password). Why: one place for the link used by the People page and invite emails.
- Privileged/multi-row work (send, nudge, import, AI) goes through `src/lib/cascades.functions.ts` with `requireSupabaseAuth` and an admin check first. Why: browser cannot be trusted to create recipients or queue emails.
- Owner-entered feedback uses an authenticated server function and an owner-checked transactional database RPC, with submission attribution and an audit entry; retry with the same response ID. Why: prevents impersonation, cross-org writes, partial audit records, and duplicate feedback on network retries.
- All outgoing email goes through `queueEmails` in `src/lib/email.server.ts`: logs to `email_log`, then sends via the `cadence-notice` template (Lovable managed email). Why: one place for logging + delivery.
- Daily reminders run from pg_cron calling `/api/public/hooks/cadence-reminders`, guarded by `authenticateCronRequest`.
- PWA: `public/manifest.webmanifest` + `public/sw.js` (network-first pages, never caches server fns/api); registered in `__root.tsx` only outside iframes/preview hosts. Why: stale caches break the editor preview. Bump the cache name on breaking asset changes.
