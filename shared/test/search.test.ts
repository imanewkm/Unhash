import { describe, expect, it } from "vitest";
import { classify, MAX_QUERY_LENGTH } from "../src/search.js";
import { isAddress, isBytes, isDecimal, isHash, parseDecimal } from "../src/hex.js";

const HASH = `0x${"ab".repeat(32)}`;
const ADDR = `0x${"cd".repeat(20)}`;

describe("classify", () => {
  it("classe les chiffres décimaux comme un numéro de bloc", () => {
    expect(classify("42")).toEqual({ ok: true, value: { kind: "block", target: "42" } });
    expect(classify("0")).toEqual({ ok: true, value: { kind: "block", target: "0" } });
  });

  it("refuse un zéro de tête, qui masque une saisie douteuse", () => {
    expect(classify("007")).toEqual({ ok: false, reason: "invalid" });
  });

  it("classe un hash 32 octets comme transaction, en minuscules", () => {
    const upper = HASH.toUpperCase().replace("0X", "0x");
    expect(classify(upper)).toEqual({
      ok: true,
      value: { kind: "transaction", target: HASH },
    });
  });

  it("classe une adresse 20 octets comme adresse, en minuscules", () => {
    const upper = ADDR.toUpperCase().replace("0X", "0x");
    expect(classify(upper)).toEqual({ ok: true, value: { kind: "address", target: ADDR } });
  });

  it("rejette les longueurs intermédiaires", () => {
    expect(classify("0x" + "ab".repeat(31))).toEqual({ ok: false, reason: "invalid" });
    expect(classify("0x" + "ab".repeat(33))).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejette une saisie vide, trop longue ou non hexadécimale", () => {
    expect(classify("   ")).toEqual({ ok: false, reason: "empty" });
    expect(classify("1".repeat(MAX_QUERY_LENGTH + 1))).toEqual({ ok: false, reason: "too_long" });
    expect(classify("0xzz")).toEqual({ ok: false, reason: "invalid" });
  });

  it("ignore les espaces autour de la saisie", () => {
    expect(classify("  42  ")).toEqual({ ok: true, value: { kind: "block", target: "42" } });
  });
});

describe("hex", () => {
  it("valide les formats", () => {
    expect(isHash(HASH)).toBe(true);
    expect(isHash(ADDR)).toBe(false);
    expect(isAddress(ADDR)).toBe(true);
    expect(isBytes("0x")).toBe(true);
    expect(isBytes("0xabc")).toBe(false);
    expect(isDecimal("123")).toBe(true);
    expect(isDecimal("")).toBe(false);
  });

  it("parse un entier plus grand que 2^53 sans perte", () => {
    const huge = "115792089237316195423570985008687907853269984665640564039457584007913129639935";
    expect(parseDecimal(huge)).toBe(2n ** 256n - 1n);
    expect(parseDecimal("1e5")).toBeNull();
  });
});
