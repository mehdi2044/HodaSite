# MODA4 fidelity — moda4-owner-20261125-v2

Owner authority: [Issue41 approval](https://github.com/mehdi2044/HodaSite/issues/41#issuecomment-7169164440).
Design assessment: [Vee](https://github.com/mehdi2044/HodaSite/issues/41#issuecomment-7168914445),
a design recommendation, not independent D70 code approval.

This supplement changes only G3/H1/H11 for the current app. All146 identities,
other normative checks, stage cumulative requirements, original deadlines and
retry policy remain. The prototype target continues to execute v1. Reports for
the app must name v2 on these rows; Stage Gate refuses missing/stale versions,
unknown or duplicate identities, incomplete reports and real contract failures.

## G3: compact footer

Preserve existing CSS `min(100%,290px)` inside the brand column. Check exact
responsive target within1px, width at least200px and height48px at supported
390/1440 viewports, original approved code-owned MODA4 SVG paths/viewBox/label,
intrinsic aspect ratio within2%, ink contrast at least4.5:1, readable control
font at least12px, full visibility/hit-testing and clipping ancestors/SVG bounds.
Check logo containment, collision with visible footer links/buttons/consent/PWA,
and separation of the Dock from the Scrollport. Functional browser tests open
privacy/install controls, persist/reopen consent and test actual click targets.
Custom merchant assets need an explicitly corresponding fixture, not silent
acceptance of an unrelated replacement in this MODA4 acceptance fixture.

## H1: native full-bleed Hero

Expected x = Scrollport.rect.x + clientLeft; width = clientWidth, tolerance1px.
Do not assume a15px scrollbar: measured RTL native gutters normally give
clientLeft15; LTR normally0; overlay/coarse-pointer environments can give0.
Require actual scrollable overflow auto/scroll, positive finite geometry. A
window-width image, inset/narrow image, bad origin or hidden scrollbar fails.
No production CSS or scrollbar treatment changes for this gate.

## H11: two semantic layouts

Keep legacy `data-moda4=shop-the-look` for section order. Add independent
`data-moda4-shop-kind=photo-banner` with `data-scene-mode=PHOTO` on the existing
ShoppableScene look renderer; its real scene-photo structure fills client bounds
like H1. A COMPOSITE renderer has its own truthful mode/kind and cannot pretend
to satisfy the PHOTO fixture contract.

`data-moda4-shop-kind=curated` identifies the actual HomeCuratedShop section and
heading. Its width is min(1320px,clientWidth), centered in the client area within
1px. Its existing padding and products/commerce remain. Both contracts check
visible controls inside the section; wrong kind/mode/structure or out-of-bounds
CTA fails. Seed and the legacy v32 restore exercise PHOTO; a separate clone of the
current isolated C9 catalogue exercises curated. Both require an actual primary purchase CTA and numeric visible product
prices, not merely an unrelated header link; negative DOM tests remove each
independently and require a failing result while the other links remain.
No conditional assertion accepts whichever arbitrary width is present.

## Capture and historical traceability

Before is production472dff3; after is the new local production candidate. Use
the same new database/media copy, route, market, language, viewport and reduced
motion state. Native fullPage only captures the outer100dvh viewport when the
storefront has internal scrolling. The capture helper scrolls the real pane,
captures1:1 tiles without CSS expansion/scrollbar hiding, excludes repeated
sticky header overlap, appends the separate Dock band once, and saves every
scroll/clip/output coordinate. Full-content height and identical data fingerprints
are recorded. Real viewport screenshots separately prove controls/Dock usability.

V1 G3 required a desktop wordmark at least50% of window width; H1 compared x0/
window width and H11 window width. These exact evaluators remain executable for
the historical prototype target in moda4-fidelity.spec.ts. Original source is
472dff344181920ed2baf55de741cbda50c752a1; the original public CI artifact15038095622
records136/146 app and146/146 prototype. Its unbalanced viewport/full-page
comparison is limited historical evidence, not whole-homepage visual acceptance.

No data backfill or migration; revert by selecting the prior code artifact and
contract files. Source472dff3/C9 and all existing previews remain protected.
D70 requires future authorized push, same-head CI/review and owner authority;
local green tests and this contract approval do not grant release/merge.

### Nested native scroll frames

Curated tabs and product cards intentionally scroll horizontally. Measure the
painted intersection with descendant overflow frames, rather than treating an
unpainted offscreen tab as escaped content. Do not clip against the Shop root or
outer page to conceal an actual escaped control. The primary purchase CTA must
be fully painted and inside the section. Browser tests scroll/focus all tabs and
size controls using native behavior, activate tabs by keyboard, and prove an
escaped primary CTA fails before restoring it. No production CSS is changed.

Footer browser checks retain the original 30s deadline and every control hit test.
Independent destination GETs are deduplicated and run in batches of two; serial
rechecking of duplicate URLs previously consumed the combined consent/link test
budget. The initial timeout and subsequent rebuild interference remain recorded.
This is harness scheduling, not a claim to fix historical Cookie/runtime faults.
