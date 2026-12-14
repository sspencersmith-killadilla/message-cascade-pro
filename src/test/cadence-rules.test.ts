import { describe, it, expect } from "vitest";
import { canSendCascades, canSubmitFeedbackOnBehalf, isCascadeRecipientRole, resolveAudience, isOverdue, completionStats, needsReminder, validateImport } from "@/lib/cadence";

const today = new Date("2026-10-12T12:00:00Z");

describe("cadence rules", () => {
  it("allows the owner, but not other roles, to submit feedback for a manager", () => {
    expect(canSubmitFeedbackOnBehalf("owner")).toBe(true);
    expect(canSubmitFeedbackOnBehalf("admin")).toBe(false);
    expect(canSubmitFeedbackOnBehalf("manager")).toBe(false);
    expect(canSubmitFeedbackOnBehalf("member")).toBe(false);
    expect(canSubmitFeedbackOnBehalf(null)).toBe(false);
  });
  it("only owners and admins can send cascades", () => {
    expect(canSendCascades("owner")).toBe(true);
    expect(canSendCascades("admin")).toBe(true);
    expect(canSendCascades("manager")).toBe(false);
    expect(canSendCascades("member")).toBe(false);
  });

  it("overdue means deadline passed and not shared", () => {
    expect(isOverdue("2026-10-11", null, today)).toBe(true);
    expect(isOverdue("2026-10-12", null, today)).toBe(false);
    expect(isOverdue("2026-10-11", "2026-10-10T00:00:00Z", today)).toBe(false);
    expect(isOverdue(null, null, today)).toBe(false);
  });

  it("computes completion percentages", () => {
    const s = completionStats([
      { acknowledged_at: "x", shared_at: "x", responded: true },
      { acknowledged_at: "x", shared_at: null },
      { acknowledged_at: null, shared_at: null },
      { acknowledged_at: null, shared_at: null },
    ]);
    expect(s.acknowledgedPct).toBe(50);
    expect(s.sharedPct).toBe(25);
    expect(s.respondedPct).toBe(25);
  });

  it("recorded feedback counts as a response without marking the manager as shared", () => {
    const stats = completionStats([{ acknowledged_at: null, shared_at: null, responded: true }]);
    expect(stats.respondedPct).toBe(100);
    expect(stats.sharedPct).toBe(0);
    expect(stats.acknowledgedPct).toBe(0);
  });

  it("reminds within the days-before window only once", () => {
    expect(needsReminder("2026-10-14", null, null, 2, today)).toBe(true);
    expect(needsReminder("2026-10-15", null, null, 2, today)).toBe(false);
    expect(needsReminder("2026-10-14", null, "2026-10-12", 2, today)).toBe(false);
  });

  it("people listed as someone's manager become managers on import", () => {
    const rows = validateImport([
      { Name: "Ana", Email: "ana@x.org", "Manager Email": "" },
      { Name: "Ben", Email: "ben@x.org", "Manager Email": "ana@x.org" },
    ]);
    expect(rows[0]?.role).toBe("manager");
    expect(rows[1]?.role).toBe("member");
    expect(validateImport([{ Name: "", Email: "bad" }])[0]?.errors).toContain("Invalid email");
  });
});

describe("admins who are also managers", () => {
  it("receive cascades only when marked as leading a team", () => {
    expect(isCascadeRecipientRole("manager")).toBe(true);
    expect(isCascadeRecipientRole("admin")).toBe(false);
    expect(isCascadeRecipientRole("admin", true)).toBe(true);
    expect(isCascadeRecipientRole("owner", true)).toBe(true);
    expect(isCascadeRecipientRole("member", true)).toBe(false);
  });
  it("admins listed as someone's manager are flagged on import", () => {
    const rows = validateImport([
      { name: "Ava", email: "ava@x.org", role: "admin" },
      { name: "Ben", email: "ben@x.org", manager: "ava@x.org" },
    ]);
    expect(rows[0]?.role).toBe("admin");
    expect(rows[0]?.leads_team).toBe(true);
  });
});

describe("who receives a cascade", () => {
  const team = [
    { id: "a", role: "manager" as const, department: "Parks" },
    { id: "b", role: "manager" as const, department: "Finance" },
    { id: "c", role: "member" as const, department: "Parks" },
    { id: "d", role: "admin" as const, leads_team: true, department: "Finance" },
    { id: "e", role: "owner" as const, department: null },
  ];
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
  it("all managers by default", () => {
    expect(ids(resolveAudience(team, {}))).toEqual(["a", "b", "d"]);
  });
  it("only managers in the chosen departments", () => {
    expect(ids(resolveAudience(team, { departments: ["Parks"] }))).toEqual(["a"]);
  });
  it("exactly the people picked, whatever their role", () => {
    expect(ids(resolveAudience(team, { memberIds: ["c", "e"], departments: ["Finance"] }))).toEqual(["c", "e"]);
  });
});
