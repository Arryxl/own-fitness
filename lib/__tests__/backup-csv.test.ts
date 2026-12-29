import { describe, expect, it } from "vitest";
import { csvCell } from "../backup";

describe("csvCell", () => {
  it("neutralizes text that a spreadsheet would run as a formula", () => {
    for (const s of ["=1+1", "+1", "-1+2", "@SUM(A1)", "\t=1"]) expect(csvCell(s)).toBe(`'${s}`);
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
  });

  it("keeps numbers and normal text untouched", () => {
    expect(csvCell(-2.5)).toBe("-2.5");
    expect(csvCell("press banca")).toBe("press banca");
    expect(csvCell(null)).toBe("");
  });
});
