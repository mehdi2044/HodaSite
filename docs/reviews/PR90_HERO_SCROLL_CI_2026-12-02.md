# PR90 fidelity failure — local test correction, 2026-12-02

Implemented against docs v1.2 / D-numbers touched: D70, D81.

Delivered SHA: a8e935ac8dbefaf3f851a288a2b29bc1f278cf40.
[CI run46771256173](https://github.com/mehdi2044/HodaSite/actions/runs/46771256173),
[fidelity job](https://github.com/mehdi2044/HodaSite/actions/runs/46771256173/job/143085041084).
This correction is independent of the local admin-navigation branch and is not pushed.

## Observed failure

The complete v2 fidelity contract passed146/146 and the FID-6 gate passed146/146.
The subsequent M4-01 hero test failed six scenarios: FA/TR/EN at1024/1440px.
Each reported H-02 on slides1–3: copy box under header. The six smaller-width
scenarios passed. Later section/fitting proof commands did not run after that failure.

`openHero` clicks a carousel control below the fold and then resets only window
scroll. The app's actual scrolling container is `.storefront-scroll`; the prototype
uses window scrolling. In a local reproduction against the exact retained Build,
1024px slide0 had scrollTop0 and no violation. Selecting slide1 left scrollTop353
while window.scrollY was0; the hero moved to y=-229 and copy to y=-112.59 beneath
the sticky header. H-02 was reproduced without source, data or CSS changes.

## Smallest correction and verification

Keep window.scrollTo(0,0) and also reset the existing storefront scrollport before
measuring the intended top-of-page composition. Do not change production CSS,
hide the header, delete a slide or relax H-02/any other assertion.

Only the six failed combinations were rerun against the retained local Build:
six passed, zero failed (1.1 minutes), FA/TR/EN at1024/1440px.
The18 hero-layout unit cases, including negative collision cases, and changed-file
ESLint pass. Local results are not a new GitHub CI result; a separately authorized
Push and a complete fresh run are still required. Independent review is missing.
No schema/data/cache/commerce/provider/backup change; rollback is a test-code revert.

The original CI log/artifact and local failed geometry are retained privately.
BFCache remains untested with no-store, and historical finance/cleanup causes stay open.
