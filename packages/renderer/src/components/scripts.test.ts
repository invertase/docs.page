import { describe, expect, test } from "bun:test";
import { jsStringContent } from "./scripts";

describe("jsStringContent", () => {
  test("leaves analytics IDs unchanged", () => {
    for (const id of ["G-ABC123", "GTM-XYZ9", "UA-1234-5", "id_with.dots"]) {
      expect(jsStringContent(id)).toBe(id);
    }
  });

  test("escapes anything that could end the string or the script", () => {
    const escaped = jsStringContent("GTM-1');alert(1);//</script>");
    expect(escaped).not.toMatch(/['<>/;()]/);
    // biome-ignore lint/security/noGlobalEval: verifying the escaped literal
    expect(eval(`'${escaped}'`)).toBe("GTM-1');alert(1);//</script>");
  });
});
