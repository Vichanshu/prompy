import { useId, type ReactNode } from "react";
import { DesignerSelect, type SelectOption } from "@/components/ui/designer-select";

/** A labelled form control with a hint and an error message tied to it. */
export function Field({
  label,
  required,
  hint,
  error,
  group,
  labelId,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  /** Use a plain group instead of a <label>, for controls with several buttons. */
  group?: boolean;
  /** id for the visible label text, so a control inside a group can point at it. */
  labelId?: string;
  children: ReactNode;
}) {
  const Wrapper = group ? "div" : "label";
  return (
    <Wrapper className={group ? "field-group" : undefined} role={group ? "group" : undefined} aria-labelledby={group ? labelId : undefined}>
      <span className="field-label" id={labelId}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
        {hint && <span className="field-hint"> · {hint}</span>}
      </span>
      {children}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </Wrapper>
  );
}

type Common = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
  error?: string;
  maxLength?: number;
  placeholder?: string;
};

export function TextField({ label, value, onChange, required, hint, error, maxLength, placeholder }: Common) {
  return (
    <Field label={label} required={required} hint={hint} error={error}>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
      />
    </Field>
  );
}

export function TextArea({
  rows = 4,
  ...props
}: Common & { rows?: number }) {
  const { label, value, onChange, required, hint, error, maxLength, placeholder } = props;
  return (
    <Field label={label} required={required} hint={hint} error={error}>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
      />
      {maxLength && value.length > maxLength * 0.8 && (
        <span className="field-count">
          {value.length.toLocaleString("en-IN")} / {maxLength.toLocaleString("en-IN")}
        </span>
      )}
    </Field>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  emptyLabel,
  error,
  footer,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  emptyLabel?: string;
  error?: string;
  /** Extra content under the control, such as a link to a related form. */
  footer?: ReactNode;
}) {
  const labelId = useId();
  const listOptions: SelectOption[] =
    emptyLabel !== undefined ? [{ value: "", label: emptyLabel }, ...options] : options;

  return (
    <Field label={label} error={error} group labelId={labelId}>
      <DesignerSelect
        value={value}
        onChange={onChange}
        options={listOptions}
        labelledBy={labelId}
        invalid={Boolean(error)}
      />
      {footer}
    </Field>
  );
}
