import { useMemo, useState } from "react";
import { isCascadeRecipientRole, resolveAudience, type OrgRole } from "@/lib/cadence";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

export interface AudienceValue {
  mode: "all" | "depts" | "people";
  depts: string[];
  picked: string[];
}

export interface AudienceMemberRow {
  id: string;
  role: OrgRole;
  leads_team: boolean;
  full_name: string | null;
  email: string;
  department: string | null;
  title?: string | null;
}

export function audienceFromCascade(c: { audience_departments: string[] | null; audience_member_ids: string[] | null }): AudienceValue {
  return {
    mode: c.audience_member_ids?.length ? "people" : c.audience_departments?.length ? "depts" : "all",
    depts: c.audience_departments ?? [],
    picked: c.audience_member_ids ?? [],
  };
}

/** What gets stored on the cascade row for this choice. */
export function audienceToRow(v: AudienceValue) {
  return { audience_departments: v.mode === "depts" ? v.depts : null, audience_member_ids: v.mode === "people" ? v.picked : null };
}

/** Nothing chosen in "depts"/"people" mode means nobody, not everybody. */
export function audienceMembers<T extends AudienceMemberRow>(members: T[], v: AudienceValue): T[] {
  if (v.mode === "people") return v.picked.length ? resolveAudience(members, { memberIds: v.picked }) : [];
  if (v.mode === "depts") return v.depts.length ? resolveAudience(members, { departments: v.depts }) : [];
  return resolveAudience(members, {});
}

const MODES = [["all", "All managers"], ["depts", "Managers in chosen departments"], ["people", "People I pick"]] as const;

export function AudiencePicker({ members, value, onChange, name = "audience" }: { members: AudienceMemberRow[]; value: AudienceValue; onChange: (v: AudienceValue) => void; name?: string }) {
  const [search, setSearch] = useState("");
  const { mode, depts, picked } = value;
  const departments = useMemo(() => [...new Set(members.map((m) => m.department).filter((d): d is string => !!d))].sort(), [members]);
  const people = useMemo(() => {
    const rank = (m: AudienceMemberRow) => (isCascadeRecipientRole(m.role, m.leads_team) ? 0 : 1);
    return [...members].sort((a, b) => rank(a) - rank(b) || (a.full_name ?? a.email).localeCompare(b.full_name ?? b.email));
  }, [members]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return people;
    return people.filter((m) => `${m.full_name ?? ""} ${m.email} ${m.department ?? ""} ${m.title ?? ""}`.toLowerCase().includes(q));
  }, [people, search]);
  const count = audienceMembers(members, value).length;

  return (
    <div>
      <div className="space-y-1.5 text-sm">
        {MODES.map(([v, label]) => (
          <label key={v} className="flex items-center gap-2">
            <input type="radio" name={name} className="h-4 w-4 accent-primary" checked={mode === v} onChange={() => onChange({ ...value, mode: v })} /> {label}
          </label>
        ))}
      </div>
      {mode === "depts" && (
        <div className="mt-3 max-h-48 space-y-1 overflow-y-auto">
          {departments.length === 0 && <p className="text-xs text-muted-foreground">No departments yet. Add them on the People page.</p>}
          {departments.map((d) => (
            <label key={d} className="flex items-center gap-2 text-sm">
              <Checkbox checked={depts.includes(d)} onCheckedChange={(v) => onChange({ ...value, depts: v ? [...depts, d] : depts.filter((x) => x !== d) })} /> {d}
            </label>
          ))}
        </div>
      )}
      {mode === "people" && (
        <div className="mt-3">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or department" aria-label="Search people" />
          <div className="mt-2 flex gap-3 text-xs">
            <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => onChange({ ...value, picked: [...new Set([...picked, ...shown.map((m) => m.id)])] })}>Select all shown</button>
            <button type="button" className="text-muted-foreground underline-offset-2 hover:underline" onClick={() => onChange({ ...value, picked: [] })}>Clear</button>
          </div>
          <div className="mt-2 max-h-72 space-y-1 overflow-y-auto rounded-md border p-2">
            {shown.length === 0 && <p className="text-xs text-muted-foreground">No one matches.</p>}
            {shown.map((m) => (
              <label key={m.id} className="flex items-start gap-2 rounded px-1 py-1 text-sm hover:bg-secondary">
                <Checkbox className="mt-0.5" checked={picked.includes(m.id)} onCheckedChange={(v) => onChange({ ...value, picked: v ? [...picked, m.id] : picked.filter((x) => x !== m.id) })} />
                <span className="min-w-0">
                  <span className="block truncate">{m.full_name ?? m.email}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[isCascadeRecipientRole(m.role, m.leads_team) ? "Manager" : m.role === "member" ? "Employee" : "Admin", m.department].filter(Boolean).join(" · ")}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">{count} {count === 1 ? "person" : "people"} will receive this.</p>
    </div>
  );
}
