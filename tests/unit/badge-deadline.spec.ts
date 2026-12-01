import { expect, it } from "vitest";
import { badgeWithinDeadline } from "../helpers/badge-deadline";
for (const ms of [0, 4999, 5000])
  it(`accepts actual DOM at ${ms}ms`, () =>
    expect(badgeWithinDeadline(10000, 10000 + ms)).toBe(true));
for (const ms of [-1, 5001, 7000, Infinity, NaN])
  it(`rejects actual DOM at ${ms}ms`, () =>
    expect(badgeWithinDeadline(10000, 10000 + ms)).toBe(false));
