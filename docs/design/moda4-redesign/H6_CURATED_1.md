# H6-CURATED-1 / H6-PHOTO-1

Implemented against docs v1.2 / D-numbers touched: D81, D74.
Authority: [owner authorization](https://github.com/mehdi2044/HodaSite/issues/41#issuecomment-7187256149).

The Curated profile is a single enabled CMS ShopLook with an explicit
`curatedLookIds` array, including an empty selection. A PHOTO image inside a
Curated look does not make it the historical PHOTO profile. The latter requires
a ShopLook with no curated property and a PHOTO scene. Unknown, missing or
duplicate ShopLook configurations are INVALID. HomepageBlocks exposes this
configuration-derived profile; it does not reorder or mutate CMS data.

Curated order: Hero → Bands → Worlds → EditorialSpotlight → CuratedShop → NewIn
→ FittingAd → Lookbook → Kids → Services. Spotlight remains meaningful when
empty: its configured section still occupies its approved position. CuratedShop
supports selecting real variants and adding a complete look; FittingAd retains
the four M4-02 final photos, scan/replay and route into fitting. Their business
purposes and relative order remain unchanged on desktop and mobile.

Historical PHOTO order: Hero → Bands → Worlds → NewIn → FittingAd → ShopLook
→ Lookbook → Kids → Services. The original prototype evaluator remains unchanged.
The app's PHOTO profile now has an explicit traceable version, H6-PHOTO-1.

The executable contract checks each section exactly once, correct Shop semantic
class/kind, positive visible geometry, DOM order and non-overlapping visual
order. A wrong CMS profile, missing/duplicate/reordered/hidden block, wrong Shop
selector or visual translation fails. Positive/negative browser fixtures run in
fa/tr/en at 390/1440; PHOTO remains executable independently. The Stage Gate
still requires all 146 unique identities and explicit H6 versions. G3/H1/H11
continue to require moda4-owner-20261125-v2; no timeout, retry or original PHOTO
assertion is weakened. No new CI or D70 approval is implied by local success.
