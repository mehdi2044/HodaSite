import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { it, expect } from "vitest";
const global = Array.from({ length: 8 }, (_, i) => `G${i + 1}`);
const ids = {
  home: [...global, ...Array.from({ length: 16 }, (_, i) => `H${i + 1}`)],
  women: [...global, "C1"],
  kids: [...global, "C1", "K1", "K2"],
  product: [...global, "P1", "P2"],
  fitting: [...global, "F1", "F2"],
  account: [...global, "A1"],
};
const rows = () =>
  Object.entries(ids).flatMap(([page, values]) =>
    ["desktop", "mobile"].flatMap((viewport) =>
      values.map((id) => ({
        page,
        viewport,
        id,
        pass: true,
        detail: "independent Stage Gate fixture",
        contractVersion:
          id === "H6"
            ? "H6-CURATED-1"
            : id === "G3" || (page === "home" && ["H1", "H11"].includes(id))
              ? "moda4-owner-20261125-v2"
              : undefined,
      })),
    ),
  );
function gate(data: ReturnType<typeof rows>, phase = 6) {
  const dir = mkdtempSync(path.join(tmpdir(), "moda4-gate-"));
  try {
    const out = path.join(dir, "test-results/moda4-fidelity/app");
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, "results.json"), JSON.stringify(data));
    return spawnSync(
      process.execPath,
      [path.resolve("scripts/check-fidelity-stage.mjs"), String(phase)],
      { cwd: dir, encoding: "utf8" },
    );
  } finally {
    if (
      !path
        .resolve(dir)
        .startsWith(path.join(path.resolve(tmpdir()), "moda4-gate-"))
    )
      throw Error("Unexpected cleanup target");
    rmSync(dir, { recursive: true, force: true });
  }
}
for (const phase of [1, 2, 3, 4, 5, 6])
  it(`Stage ${phase} accepts a complete versioned contract`, () =>
    expect(gate(rows(), phase).status).toBe(0));
for (const id of ["G3", "H1", "H11"])
  it(`Stage 6 refuses real ${id} failures`, () => {
    const data = rows();
    data.find((r) => r.id === id)!.pass = false;
    expect(gate(data).status).not.toBe(0);
  });
it("refuses an unversioned old successful report", () => {
  const data = rows().map((r) => ({ ...r, contractVersion: undefined }));
  expect(gate(data).status).not.toBe(0);
});
it("refuses incomplete reports", () =>
  expect(gate(rows().slice(1)).status).not.toBe(0));
it("refuses duplicates even with the same count", () => {
  const data = rows();
  data[1] = data[0];
  expect(gate(data).status).not.toBe(0);
});
it("refuses arbitrary replacement identities", () => {
  const data = rows();
  data[1].id = "G999";
  expect(gate(data).status).not.toBe(0);
});
