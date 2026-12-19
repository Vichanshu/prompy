import { useState } from "react";
import type { Access } from "@/lib/domain";
import { LIMITS } from "@/lib/drafts/limits";
import { eligibilityMessage, type PaidEligibility } from "@/lib/publishing/eligibility";
import { Field } from "./fields";
import type { SectionProps } from "./types";

const CHOICES: { value: Access; title: string; text: string }[] = [
  { value: "free", title: "Free to use", text: "Everyone who can see it can copy the full prompt." },
  { value: "paid", title: "Paid", text: "Buyers unlock the full prompt; everyone else sees the example." },
];

export function AccessSection({ fields, errors, update, eligibility }: SectionProps & { eligibility: PaidEligibility }) {
  // A prompt that opened as paid stays selectable; the server decides on save and submit.
  const [openedPaid] = useState(fields.access === "paid");
  const paidLocked = !eligibility.allowed && !openedPaid && fields.access !== "paid";
  return (
    <section className="form-card">
      <span className="eyebrow">04 / ACCESS & PRICE</span>
      <h2>Free or paid?</h2>
      <p>
        Your draft stays private. This is the access you intend for when it is
        published; a reviewer checks it too. Buyers pay from their wallet, and
        you earn the price minus the platform fee.
      </p>
      <div className="choice-grid" role="radiogroup" aria-label="Access">
        {CHOICES.map((choice) => (
          <label
            key={choice.value}
            className={fields.access === choice.value ? "choice-card selected" : "choice-card"}
          >
            <input
              type="radio"
              name="access"
              checked={fields.access === choice.value}
              disabled={choice.value === "paid" && paidLocked}
              onChange={() => update({ access: choice.value })}
            />
            <b>{choice.title}</b>
            <span>{choice.text}</span>
          </label>
        ))}
      </div>
      {!eligibility.allowed && <p role="note">{eligibilityMessage(eligibility)}</p>}
      {fields.access === "paid" && (
        <Field label="Price in rupees" required hint="whole rupees" error={errors.price}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={fields.price}
            onChange={(event) => update({ price: event.target.value })}
            placeholder="e.g. 499"
            aria-invalid={Boolean(errors.price)}
          />
        </Field>
      )}
      {fields.access === "paid" && (
        <Field
          label="Public preview"
          required
          hint={`shown before buying, up to ${LIMITS.preview.toLocaleString("en-IN")} characters`}
          error={errors.preview}
        >
          <textarea
            rows={3}
            maxLength={LIMITS.preview}
            value={fields.preview}
            onChange={(event) => update({ preview: event.target.value })}
            placeholder="What buyers get, in a sentence or two. Never paste the prompt itself here."
            aria-invalid={Boolean(errors.preview)}
          />
        </Field>
      )}
    </section>
  );
}
