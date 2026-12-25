/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { JsonScalar } from "@runelay/shared";
import { formatConditionValue, parseConditionValue } from "../condition-value";

describe("condition value", () => {
  test.each<[JsonScalar]>([
    ['"quoted"'],
    [' "quoted" '],
    ['""'],
    ['"\\"nested\\""'],
    ['"\\u0061"'],
    ['say "hi"'],
    ['"open'],
    ["plain"],
    [" padded "],
    [""],
    ['{"a":1}'],
    ["5"],
    [" 5 "],
    ["true"],
    ["null"],
    [5],
    [-1.5],
    [0],
    [true],
    [false],
    [null],
  ])("editing without changes keeps %j", (value) => {
    expect(parseConditionValue(formatConditionValue(value))).toBe(value);
  });

  test.each<[string, JsonScalar]>([
    ["plain", "plain"],
    ['"5"', "5"],
    ["5", 5],
    ["true", true],
    ["null", null],
    ['"quoted"', "quoted"],
  ])("typing %s keeps its meaning", (text, value) => {
    expect(parseConditionValue(text)).toBe(value);
  });

  test("simple text is shown without extra quotes", () => {
    expect(formatConditionValue("plain")).toBe("plain");
    expect(formatConditionValue('say "hi"')).toBe('say "hi"');
    expect(formatConditionValue(undefined)).toBe("");
  });
});
