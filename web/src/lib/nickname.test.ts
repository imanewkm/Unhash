import { describe, expect, it } from "vitest";
import { initials, nickname } from "./nickname";

const address = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;

describe("nicknames", () => {
  it("stay the same for one address, however it is written", () => {
    const mixed = "0xAbCdEf0123456789aBcDeF0123456789abcdef01";
    expect(nickname(mixed)).toBe(nickname(mixed.toLowerCase()));
    // Changing the lists would rename everybody: this keeps one name fixed.
    expect(nickname(`0x${"b0".repeat(20)}`)).toMatchInlineSnapshot(`"Joyful Toucan"`);
  });

  it("are two words, and spread out even for neighbouring addresses", () => {
    const names = Array.from({ length: 4096 }, (_, n) => nickname(address(n)));
    expect(names.every((name) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(name))).toBe(true);
    // Drawing 4,096 times among 4,096 names should give about 2,589 different ones.
    expect(new Set(names).size).toBeGreaterThan(2450);
    expect(initials("Brave Otter")).toBe("BO");
  });
});
