import { describe, expect, test } from "bun:test";
import {
  getSiteThemeProviderOptions,
  shouldShowThemeToggle,
} from "./site-theme";

describe("getSiteThemeProviderOptions", () => {
  test("returns no options when the config sets neither field", () => {
    expect(getSiteThemeProviderOptions(undefined)).toEqual({});
    expect(getSiteThemeProviderOptions({})).toEqual({});
    expect(getSiteThemeProviderOptions({ theme: {} })).toEqual({});
  });

  test("passes defaultTheme through", () => {
    expect(
      getSiteThemeProviderOptions({ theme: { defaultTheme: "dark" } }),
    ).toEqual({ defaultTheme: "dark" });
  });

  test("passes forcedTheme through", () => {
    expect(
      getSiteThemeProviderOptions({ theme: { forcedTheme: "light" } }),
    ).toEqual({ forcedTheme: "light" });
  });

  test("forcedTheme overrides defaultTheme", () => {
    expect(
      getSiteThemeProviderOptions({
        theme: { defaultTheme: "light", forcedTheme: "dark" },
      }),
    ).toEqual({ forcedTheme: "dark" });
  });
});

describe("shouldShowThemeToggle", () => {
  test("shows the toggle by default", () => {
    expect(shouldShowThemeToggle(undefined)).toBe(true);
    expect(shouldShowThemeToggle({})).toBe(true);
    expect(shouldShowThemeToggle({ header: {} })).toBe(true);
  });

  test("respects header.showThemeToggle", () => {
    expect(shouldShowThemeToggle({ header: { showThemeToggle: true } })).toBe(
      true,
    );
    expect(shouldShowThemeToggle({ header: { showThemeToggle: false } })).toBe(
      false,
    );
  });

  test("still shows the toggle when only defaultTheme is set", () => {
    expect(shouldShowThemeToggle({ theme: { defaultTheme: "dark" } })).toBe(
      true,
    );
  });

  test("hides the toggle when forcedTheme is set, even if showThemeToggle is true", () => {
    expect(
      shouldShowThemeToggle({
        theme: { forcedTheme: "dark" },
        header: { showThemeToggle: true },
      }),
    ).toBe(false);
  });
});
