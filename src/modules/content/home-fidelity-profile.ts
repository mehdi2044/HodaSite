/** Explicit CMS kind, not image content or arbitrary PHOTO banners. */
export function homeFidelityProfile(
  blocks: readonly {
    type: string;
    enabled?: boolean;
    curatedLookIds?: unknown;
    scene?: { mode?: string };
  }[],
) {
  const shops = blocks.filter(
    (b) => b.enabled !== false && b.type === "ShopLook",
  );
  if (shops.length !== 1) return "INVALID";
  const shop = shops[0];
  if (Array.isArray(shop.curatedLookIds)) return "H6-CURATED-1";
  if (shop.curatedLookIds === undefined && shop.scene?.mode === "PHOTO")
    return "H6-PHOTO-1";
  return "INVALID";
}
