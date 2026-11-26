# Local cart identity correction

Implemented against docs v1.2 / D74; D70 unchanged.

Mehdi explicitly authorized this local isolated correction in the current task.
The supplied Issue41 reference7204359807 returned404; this is recorded rather
than attributed an invented body. Current owner instructions authorize execution.
Preserve8799302/3540,3550,3560 and every previous source/data reference.

Reproduce the unchanged5000ms failure first on a fresh database and baseline
production artifact. Then keep badge display in a per-document active route
projection, with pending identity, generation/request/market guards. Only an
authorized GET may switch display context; stale RSC or actions cannot do so.
Revisions remain ordered within scope. Drawer data stays unavailable until its
context/scope/revision matches. Do not change money, checkout, HMAC or auth grants.

Auth forms emit payload-free invalidation. Existing Auth.js actions also emit a
nonsecret opaque display-change cookie; it grants no authority and is never read
by cart authorization. Cookie Store observes response-header changes before RSC.
An unsupported-browser fallback watches only that local cookie, only during an
auth transition, at100ms for at most5000ms; it never retries a network request.
Stop observation on change/dispose/offline. Focus/visibility/pageshow and explicit
settlement remain event-driven reconciliation paths. Auth cookies stay HttpOnly;
the existing redirect, OTP verification and cart cleanup behavior stay intact.

Verify real auth/two customers, zero/nonzero reads, held RSC/document and stale
action, revision ordering, BFCache/back/forward/refresh, revoked session, locale/
market,503/offline/rollback and old drawer denial. Retain initial failures and
run24 badge scenarios, H6/PHOTO/G3/H1/H11, M4-02, Cart/Checkout, full Vitest,
Playwright, lint/typecheck/build and secret scan on the final SHA. No artificial
timeout/retry/assertion changes. Historical finance/cleanup failures stay open.
No push, PR, PR90 change, merge, main, public deployment or original DB mutation.
Post sanitized Issue41 evidence and stop.
