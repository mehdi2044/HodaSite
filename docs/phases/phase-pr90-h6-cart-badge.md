# Local H6 and committed cart projection

Implemented against docs v1.2. D-numbers touched: D74, D81; D70 unchanged.

Authorization: https://github.com/mehdi2044/HodaSite/issues/41#issuecomment-7187256149

Preserve fc420b29, all reference previews, approved M4-02 media/geometry and
G3/H1/H11. Work only in an independent worktree, new PostgreSQL instance,
volume, databases and media copy. No push, PR, merge, main change or release.

H6-CURATED-1 preserves the approved ten-block order; PHOTO remains historical.
Identify the CMS profile and rendered semantic kind, enforce uniqueness, order
and visible geometry, and exercise invalid profiles and DOM regressions.

Return a server-derived scope, revision and totalQuantity only after the cart
transaction commits. A per-document client projection accepts authenticated
action results, rejects stale revisions and scopes, and reconciles tab/focus
invalidations through the read-only public projection GET /api/cart/badge. The
initial read Server Action was blocked by the same client action queue under a
real delayed-response test; its failed trace remains. See D74 clarification.
A readable opaque scope cookie
is display metadata only (no cart token, quantity or authorization). It pairs
with the existing HttpOnly cart cookie to disambiguate competing first carts.
Never trust broadcast quantities. Hide stale drawer contents until RSC reaches
the displayed revision. Do not change quote, money, inventory or checkout rules.

Verify real PostgreSQL commit/rollback/concurrency, revision ordering, session
and market isolation, two tabs, refresh, removal/re-add, 24 browser scenarios at
the unchanged 5000ms deadline/retries zero, H6 positive/negative cases, existing
Cart/Checkout and four final photos. Run production build, lint, typecheck,
Playwright, complete Fidelity/stage gate and full Vitest on the candidate SHA.
Keep initial and final failures. Publish sanitized evidence to Issue #41 and stop.
