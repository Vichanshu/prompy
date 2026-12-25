import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import {
  THEME_STORAGE_KEY,
  isTheme,
  otherTheme,
  resolveTheme,
  themeInitScript,
} from "@/lib/theme/theme";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, "utf8");
const themeCss = read("styles/theme.css");
const [lightBlock, darkTail] = themeCss.split(':root[data-theme="dark"]');
const darkBlock = darkTail.slice(0, darkTail.indexOf("}"));

function tokens(block: string) {
  return new Map(
    [...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );
}
const light = tokens(lightBlock);
const dark = new Map([...light, ...tokens(darkBlock)]);

describe("choosing a theme", () => {
  it("keeps a saved choice", () => {
    assert.equal(resolveTheme("dark", false), "dark");
    assert.equal(resolveTheme("light", true), "light");
  });
  it("follows the device until the visitor chooses", () => {
    assert.equal(resolveTheme(null, true), "dark");
    assert.equal(resolveTheme(null, false), "light");
    assert.equal(resolveTheme("purple", true), "dark", "an unknown value is ignored");
  });
  it("knows only light and dark", () => {
    assert.ok(isTheme("light") && isTheme("dark"));
    assert.ok(!isTheme("system") && !isTheme(undefined));
    assert.equal(otherTheme("light"), "dark");
    assert.equal(otherTheme("dark"), "light");
  });
});

describe("the start-up script", () => {
  function run(saved: string | null | Error, prefersDark: boolean | Error) {
    const attributes: Record<string, string> = {};
    runInNewContext(themeInitScript, {
      localStorage: {
        getItem(key: string) {
          assert.equal(key, THEME_STORAGE_KEY);
          if (saved instanceof Error) throw saved;
          return saved;
        },
      },
      window: {
        matchMedia() {
          if (prefersDark instanceof Error) throw prefersDark;
          return { matches: prefersDark };
        },
      },
      document: {
        documentElement: {
          setAttribute: (name: string, value: string) => void (attributes[name] = value),
        },
      },
    });
    return attributes["data-theme"];
  }

  it("applies the saved theme before paint", () => {
    assert.equal(run("dark", false), "dark");
    assert.equal(run("light", true), "light");
  });
  it("falls back to the device setting", () => {
    assert.equal(run(null, true), "dark");
    assert.equal(run("junk", false), "light");
  });
  it("never throws when storage or matchMedia is blocked", () => {
    assert.equal(run(new Error("blocked"), true), "dark");
    assert.equal(run(new Error("blocked"), new Error("missing")), "light");
  });
});

describe("colour tokens", () => {
  const sheets = readdirSync(`${root}styles`).filter((f) => f.endsWith(".css") && f !== "theme.css");

  it("are defined in the light block for every colour the dark block changes", () => {
    for (const name of tokens(darkBlock).keys()) assert.ok(light.has(name), `${name} has no light value`);
  });

  it("cover every variable the stylesheets use", () => {
    for (const sheet of sheets) {
      for (const [, name] of read(`styles/${sheet}`).matchAll(/var\((--[\w-]+)/g)) {
        assert.ok(light.has(name), `${sheet} uses ${name}, which styles/theme.css does not define`);
      }
    }
  });

  it("are the only place a colour is written", () => {
    const literal = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|:\s*(white|black)\s*;/i;
    for (const sheet of sheets) {
      read(`styles/${sheet}`)
        .split("\n")
        .forEach((line, i) => assert.ok(!literal.test(line), `styles/${sheet}:${i + 1} writes a colour: ${line.trim()}`));
    }
  });

  it("are not bypassed by hard-coded colours in components", () => {
    // The Google sign-in logo keeps its brand colours. The share picture is drawn
    // on the server as an image, where stylesheet tokens do not exist.
    const allowed = new Set(["components/auth/auth-form.tsx", "app/opengraph-image.tsx"]);
    const walk = (dir: string): string[] =>
      readdirSync(`${root}${dir}`, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".tsx") ? [`${dir}/${entry.name}`] : [],
      );
    for (const file of [...walk("components"), ...walk("app")]) {
      if (allowed.has(file)) continue;
      assert.ok(!/#[0-9a-f]{6}\b|rgba?\(/i.test(read(file)), `${file} hard-codes a colour; use a token from styles/theme.css`);
    }
  });
});

describe("contrast in both themes", () => {
  function luminance(hex: string) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function ratio(theme: Map<string, string>, text: string, background: string) {
    const a = luminance(theme.get(`--${text}`)!);
    const b = luminance(theme.get(`--${background}`)!);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  // Text and the surface it sits on. All must meet WCAG AA for body text.
  const pairs: [string, string][] = [
    ["ink", "paper"], ["ink", "light"], ["ink", "surface"], ["ink", "tint-panel"], ["ink", "hover"],
    ["ink", "collection-1"], ["ink", "collection-2"], ["ink", "collection-3"],
    ["muted", "collection-1"], ["muted", "collection-2"], ["muted", "collection-3"],
    ["muted", "paper"], ["muted", "light"], ["muted", "surface"], ["muted", "tint-section"], ["muted", "tint-strip"],
    ["blue", "paper"], ["blue", "light"], ["blue", "surface"], ["olive", "paper"], ["olive", "light"],
    ["on-ink", "ink"], ["on-ink-muted", "ink"], ["light", "ink"], ["light", "olive"], ["light", "ink-hover"],
    ["on-blue", "blue-fill"], ["on-blue-muted", "blue-fill"], ["on-danger", "danger-fill"], ["on-danger", "danger-fill-hover"],
    ["success-text", "green-bg"], ["success-text", "paper"], ["green-ink", "green-tint"], ["green-ink", "green-wash"],
    ["danger-text", "surface"], ["danger-text", "paper"], ["danger-muted", "danger-bg"], ["danger-ink", "danger-bg"],
    ["warning-text", "paper"], ["blue-ink", "blue-bg"], ["blue", "blue-bg"],
    ["text-label", "surface"], ["text-nav", "paper"], ["text-warm", "surface"],
    ["on-heat", "heat-1"], ["heat-1", "paper"], ["heat-1", "light"],
    ["footer-text-soft", "footer-bg"], ["footer-link", "footer-bg"], ["code-panel-text", "code-panel-bg"],
  ];

  for (const [name, theme] of [["light", light], ["dark", dark]] as const) {
    it(`meets 4.5:1 for text in ${name} mode`, () => {
      for (const [text, background] of pairs) {
        const value = ratio(theme, text, background);
        assert.ok(value >= 4.5, `${text} on ${background} is ${value.toFixed(2)}:1 in ${name} mode`);
      }
    });
  }
});
