"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  findOptionIndexByValue,
  nextOptionIndex,
  typeaheadOptionIndex,
  type SelectOption,
} from "@/lib/ui/select-state";

export type { SelectOption };

/**
 * Accessible custom dropdown replacing native HTML <select> controls.
 * Supports both controlled (`value` + `onChange`) and GET-form uncontrolled
 * (`name` + `defaultValue`) usage via a hidden <input>.
 */
export function DesignerSelect({
  options,
  value,
  defaultValue,
  name,
  onChange,
  ariaLabel,
  labelledBy,
  describedBy,
  disabled = false,
  invalid = false,
  compact = false,
  className = "",
}: {
  options: readonly SelectOption[];
  value?: string;
  defaultValue?: string;
  name?: string;
  onChange?: (value: string) => void;
  ariaLabel?: string;
  labelledBy?: string;
  describedBy?: string;
  disabled?: boolean;
  invalid?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const controlled = value !== undefined;
  const fallbackValue = options[0]?.value ?? "";
  const [internalValue, setInternalValue] = useState(defaultValue ?? fallbackValue);
  const currentValue = controlled ? value : internalValue;

  const [open, setOpen] = useState(false);
  // Before hydration (and without JavaScript) a real native <select> carries
  // the field and the custom button waits; once the menu works the hidden input
  // takes over, so exactly one successful control exists in both modes.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [activeIndex, setActiveIndex] = useState(() =>
    findOptionIndexByValue(options, currentValue),
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const optionRefs = useRef<(HTMLLIElement | null)[]>([]);

  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-opt-${index}`;

  const selectedIndex = findOptionIndexByValue(options, currentValue);
  const selectedOption = options[selectedIndex] ?? options[0];
  // A value that is not one of the options is shown as the first option, so
  // that is also what a form submits (never a filter the control calls inactive).
  const submittedValue = selectedIndex >= 0 ? currentValue : fallbackValue;
  // The closed button is named by its field label and its current choice.
  const valueId = `${baseId}-value`;
  const labelId = `${baseId}-label`;
  const triggerLabelledBy = `${labelledBy ?? (ariaLabel ? labelId : "")} ${valueId}`.trim();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const activeNode = optionRefs.current[activeIndex];
    activeNode?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const commit = (nextValue: string) => {
    if (!controlled) setInternalValue(nextValue);
    onChange?.(nextValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const openMenu = (startIndex = selectedIndex) => {
    if (disabled || options.length === 0) return;
    setActiveIndex(startIndex >= 0 ? startIndex : 0);
    setOpen(true);
    requestAnimationFrame(() => listRef.current?.focus());
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu(
        open
          ? nextOptionIndex(options.length, activeIndex, event.key)
          : selectedIndex,
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      openMenu(0);
    } else if (event.key === "End") {
      event.preventDefault();
      openMenu(Math.max(0, options.length - 1));
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else {
      const match = typeaheadOptionIndex(options, event.key, selectedIndex);
      if (match >= 0) {
        event.preventDefault();
        openMenu(match);
      }
    }
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.preventDefault();
      setActiveIndex((current) =>
        nextOptionIndex(options.length, current, event.key as "ArrowDown" | "ArrowUp" | "Home" | "End"),
      );
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const chosen = options[activeIndex];
      if (chosen) commit(chosen.value);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const match = typeaheadOptionIndex(options, event.key, activeIndex);
    if (match >= 0) {
      event.preventDefault();
      setActiveIndex(match);
    }
  };

  return (
    <div
      ref={rootRef}
      className={`designer-select${compact ? " compact" : ""}${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
    >
      {ariaLabel && !labelledBy && (
        <span id={labelId} className="sr-only">
          {ariaLabel}
        </span>
      )}
      {!hydrated && (
        <select
          name={name}
          defaultValue={submittedValue}
          className="designer-select-native"
          aria-label={labelledBy ? undefined : ariaLabel}
          aria-labelledby={labelledBy}
          disabled={disabled}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
      {name && hydrated && <input type="hidden" name={name} value={submittedValue} />}
      <button
        ref={triggerRef}
        type="button"
        className="designer-select-trigger"
        hidden={!hydrated}
        disabled={disabled || options.length === 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-labelledby={triggerLabelledBy}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onClick={() => {
          if (disabled) return;
          if (open) setOpen(false);
          else openMenu(selectedIndex);
        }}
        onKeyDown={onTriggerKeyDown}
      >
        <span id={valueId} className="designer-select-value">{selectedOption?.label ?? ""}</span>
        <ChevronDown size={15} className="designer-select-chevron" aria-hidden="true" />
      </button>
      {open && options.length > 0 && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          tabIndex={-1}
          aria-label={labelledBy ? undefined : ariaLabel}
          aria-labelledby={labelledBy}
          aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
          className="designer-select-menu"
          onKeyDown={onListKeyDown}
        >
          {options.map((option, index) => {
            const isSelected = option.value === currentValue;
            const isActive = index === activeIndex;
            return (
              <li
                key={option.value}
                ref={(node) => {
                  optionRefs.current[index] = node;
                }}
                id={optionId(index)}
                role="option"
                aria-selected={isSelected}
                className={`designer-select-option${isSelected ? " selected" : ""}${isActive ? " active" : ""}`}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => commit(option.value)}
              >
                <span>{option.label}</span>
                {isSelected && <Check size={14} aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
