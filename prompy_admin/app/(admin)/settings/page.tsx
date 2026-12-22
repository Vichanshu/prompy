import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SubmitButton } from "@/components/submit-button";
import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { listSettingChanges, listSettings, type SettingRow } from "@/lib/server/settings";
import { SETTING_NOTICES } from "@/lib/settings/rules";
import { saveSettingAction } from "./actions";

export const metadata: Metadata = { title: "Settings" };

const when = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ") + " UTC";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "settings.view")) notFound();
  const query = await searchParams;
  const [settings, changes] = await Promise.all([listSettings(), listSettingChanges(20)]);
  const error = messageFor(query.error, STAFF_ERRORS);
  const notice = messageFor(query.notice, SETTING_NOTICES);
  const areas = [...new Set(settings.map((s) => s.area))];
  const names = new Map(settings.map((s) => [s.key, s.label]));

  return (
    <section className="page">
      <span className="eyebrow">PLATFORM</span>
      <h1>Settings</h1>
      <p className="muted">
        Limits that apply to everyone. A change reaches the app within a minute. Lowering a limit never cancels work already
        waiting; it only stops new work past the new number. Leave a box empty to use the built-in default. Each change needs
        a fresh emailed code and is written to the audit log.
      </p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      {areas.map((area) => (
        <section key={area} className="st-area" aria-labelledby={`area-${area.replace(/\W+/g, "-")}`}>
          <h2 id={`area-${area.replace(/\W+/g, "-")}`}>{area}</h2>
          <ul className="st-list">
            {settings.filter((s) => s.area === area).map((s) => (
              <SettingForm key={s.key} setting={s} />
            ))}
          </ul>
        </section>
      ))}

      <h2>Recent changes</h2>
      {changes.length === 0 ? (
        <p className="muted">Nothing has been changed yet. Every setting is at its built-in default.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col">When</th><th scope="col">Setting</th><th scope="col">Change</th><th scope="col">By</th></tr>
            </thead>
            <tbody>
              {changes.map((c) => (
                <tr key={c.id}>
                  <td>{when(c.at)}</td>
                  <td className="break">{names.get(c.key) ?? c.label ?? c.key}</td>
                  <td>{c.before} → {c.after}</td>
                  <td className="break">{c.by ? `@${c.by}` : "Unknown"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SettingForm({ setting: s }: { setting: SettingRow }) {
  const inputId = `v-${s.key}`;
  const live = s.value ?? s.defaultValue;
  return (
    <li className="st-item">
      <form action={saveSettingAction} className="st-form">
        <input type="hidden" name="key" value={s.key} />
        <input type="hidden" name="expected" value={s.updatedAt.toISOString()} />
        <div className="st-text">
          <label htmlFor={inputId} className="st-label">{s.label}</label>
          <p className="muted st-desc">{s.description}</p>
          <p className="muted st-meta">
            Now <strong>{live}</strong> {s.unit}{s.value === null ? " (default)" : ""}. Default {s.defaultValue}. Allowed {s.min} to {s.max}.
            {s.updatedBy ? ` Last changed by @${s.updatedBy} on ${when(s.updatedAt)}.` : ""}
          </p>
        </div>
        <div className="st-controls">
          <input id={inputId} name="value" type="number" inputMode="numeric" min={s.min} max={s.max} step={1} defaultValue={s.value ?? ""} placeholder={String(s.defaultValue)} className="input st-input" />
          <SubmitButton pendingText="Saving…">Save</SubmitButton>
        </div>
      </form>
    </li>
  );
}
