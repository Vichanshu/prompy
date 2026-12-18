export type SelectOption = {
  value: string;
  label: string;
};

/**
 * Pure keyboard navigation helpers for DesignerSelect so listbox navigation
 * and type-ahead behavior stay unit-tested under node:test.
 */
export function nextOptionIndex(
  count: number,
  current: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
): number {
  if (count <= 0) return -1;
  const safeCurrent = current >= 0 && current < count ? current : 0;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return (safeCurrent + 1) % count;
  return (safeCurrent - 1 + count) % count;
}

export function findOptionIndexByValue(
  options: readonly SelectOption[],
  value: string,
): number {
  const index = options.findIndex((option) => option.value === value);
  return index >= 0 ? index : 0;
}

export function typeaheadOptionIndex(
  options: readonly SelectOption[],
  char: string,
  fromIndex: number,
): number {
  if (!options.length || char.length !== 1) return -1;
  const needle = char.toLowerCase();
  if (!/[a-z0-9]/i.test(needle)) return -1;
  for (let offset = 1; offset <= options.length; offset++) {
    const idx = (Math.max(0, fromIndex) + offset) % options.length;
    if (options[idx]?.label.trim().toLowerCase().startsWith(needle)) {
      return idx;
    }
  }
  return -1;
}
