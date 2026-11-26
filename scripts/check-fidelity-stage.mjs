// Same 146 identities; G3/H1/H11 use owner-approved versioned v2 contracts.
// Until FID-6, the full suite also reports later-stage failures. A crash, missing
// measurement, regression below the baseline, or any active-stage failure is fatal.
import fs from "node:fs";
const phase = Number(process.argv[2]);
if (!Number.isInteger(phase) || phase < 1 || phase > 6)
  throw Error("FID phase must be 1..6");
const rows = JSON.parse(
  fs.readFileSync("test-results/moda4-fidelity/app/results.json", "utf8"),
);
const groups = {
  home: ["H", 2],
  women: ["C", 3],
  kids: ["CK", 3],
  product: ["P", 4],
  fitting: ["F", 5],
  account: ["A", 6],
};
const counts = {
  home: 24,
  women: 9,
  kids: 11,
  product: 10,
  fitting: 10,
  account: 9,
};
if (rows.length !== 146) throw Error(`Incomplete report: ${rows.length}/146`);
const keys = new Set();
for (const r of rows) {
  if (
    !groups[r.page] ||
    !["desktop", "mobile"].includes(r.viewport) ||
    typeof r.pass !== "boolean"
  )
    throw Error("Invalid measurement");
  const key = `${r.page}/${r.viewport}/${r.id}`;
  if (keys.has(key)) throw Error(`Duplicate measurement ${key}`);
  keys.add(key);
  const suffix = {
    home: /^H(?:[1-9]|1[0-6])$/,
    women: /^C1$/,
    kids: /^(?:C1|K[12])$/,
    product: /^P[12]$/,
    fitting: /^F[12]$/,
    account: /^A1$/,
  }[r.page];
  if (!/^G[1-8]$/.test(r.id) && !suffix.test(r.id))
    throw Error(`Unknown measurement ${key}`);
  if (
    r.page === "home" &&
    r.id === "H6" &&
    !["H6-CURATED-1", "H6-PHOTO-1"].includes(r.contractVersion)
  )
    throw Error(`Missing/stale H6 contract version ${key}`);
  if (
    (r.id === "G3" || (r.page === "home" && ["H1", "H11"].includes(r.id))) &&
    r.contractVersion !== "moda4-owner-20261125-v2"
  )
    throw Error(`Missing/stale contract version ${key}`);
}
for (const [page, count] of Object.entries(counts))
  for (const viewport of ["desktop", "mobile"]) {
    if (
      rows.filter((r) => r.page === page && r.viewport === viewport).length !==
      count
    )
      throw Error(`Incomplete ${page}/${viewport}`);
  }
const active = rows.filter(
  (r) =>
    r.id.startsWith("G") ||
    (phase >= groups[r.page][1] && groups[r.page][0].includes(r.id[0])),
);
const failed = active.filter((r) => !r.pass);
const passed = rows.filter((r) => r.pass).length;
console.log(
  `Full contract moda4-owner-20261125-v2: ${passed}/146. FID-${phase}: ${active.length - failed.length}/${active.length}.`,
);
if (passed < 44 || failed.length)
  throw Error(
    failed
      .map((r) => `${r.page}/${r.viewport} ${r.id}: ${r.detail}`)
      .join("\n") || "Baseline regression",
  );
