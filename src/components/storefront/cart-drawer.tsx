"use client";
import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-path";
import { CommerceForm } from "./commerce-form";
import { updateCartAction } from "@/app/[locale]/commerce-actions";
import { useEffect, useRef, useSyncExternalStore, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ResponsiveImage, type ResponsiveImageMedia } from "./responsive-image";
import { useTranslations } from "next-intl";
import { StorefrontIcon } from "./storefront-icon";
import { Iso } from "./iso";

import { useCartBadge } from "./cart-badge-store";
import type { CartBadgeSnapshot } from "@/modules/cart/badge-contract";

const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function CartDrawer({
  snapshot,
  renderedIdentityHint,
  loadedRevisionReady,
  locale,
  marketCode,
  items,
  currency,
  subtotal,
  total,
  marketMismatch = false,
  quoteUnavailable = false,
}: {
  snapshot: CartBadgeSnapshot;
  renderedIdentityHint?: string;
  loadedRevisionReady: boolean;
  locale: string;
  marketCode?: string;
  items: {
    id?: string;
    variantId?: string;
    title: string;
    quantity: number;
    image?: ResponsiveImageMedia;
    color?: string;
    size?: string;
    price?: string;
  }[];
  currency: string;
  subtotal?: string;
  total?: string;
  marketMismatch?: boolean;
  quoteUnavailable?: boolean;
}) {
  const t = useTranslations("commerce"),
    shopping = useTranslations("shopping");
  const dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const interactive = useSyncExternalStore(
    subscribeToHydration,
    getClientSnapshot,
    getServerSnapshot,
  );
  const router = useRouter(),
    [refreshing, startRefresh] = useTransition();
  useEffect(() => {
    const focus = () => {
      if (dialog.current?.open) startRefresh(() => router.refresh());
    };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [router]);
  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);
  const {
    current,
    drawerReady: projectionReady,
    scopePending,
  } = useCartBadge(snapshot, locale, marketCode ?? "", renderedIdentityHint);
  const drawerReady = interactive && projectionReady && loadedRevisionReady;
  const count = !interactive || scopePending ? "…" : current.totalQuantity;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="moda-tool storefront-cart-toggle"
        // A document navigation can paint the trigger before React can open it.
        disabled={!interactive}
        aria-busy={!interactive || scopePending}
        data-cart-revision={current.revision}
        data-cart-scope={current.scope}
        aria-label={`${t("cart")} (${count})`}
        onClick={() => {
          dialog.current?.showModal();
          startRefresh(() => router.refresh());
        }}
      >
        <StorefrontIcon name="cart" />
        <bdi aria-hidden="true">{count}</bdi>
      </button>
      <dialog
        ref={dialog}
        className="moda-cart-drawer"
        aria-label={t("cart")}
        aria-busy={!drawerReady}
        onClose={() => trigger.current?.focus()}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        <button
          type="button"
          className="moda-tool justify-self-end"
          onClick={() => dialog.current?.close()}
        >
          {shopping("close")}
        </button>
        <h2>
          {t("cart")} · <Iso>{currency}</Iso>
        </h2>
        {(refreshing || !drawerReady) && <p role="status">{t("working")}</p>}
        {drawerReady && marketMismatch && (
          <p role="status">{t("marketWarning")}</p>
        )}
        {drawerReady && quoteUnavailable && (
          <p role="status">{t("quoteUnavailable")}</p>
        )}
        {drawerReady &&
          (items.length ? (
            items.slice(0, 5).map((item, n) => (
              <article key={item.id ?? n} className="moda-drawer-item">
                {item.image ? (
                  <ResponsiveImage
                    media={item.image}
                    locale={locale as "fa" | "tr" | "en"}
                    role="thumbnail"
                    sizes="80px"
                  />
                ) : (
                  <span />
                )}
                <div>
                  <h3>{item.title}</h3>
                  <p>
                    {item.color} · <Iso>{item.size}</Iso> ×{" "}
                    {new Intl.NumberFormat(locale).format(item.quantity)}
                  </p>
                  {item.price && (
                    <p className="moda-price">
                      <Iso>{item.price}</Iso>
                    </p>
                  )}
                  {item.variantId && (
                    <CommerceForm
                      action={updateCartAction.bind(null, locale)}
                      className="moda-drawer-quantity"
                    >
                      <input
                        type="hidden"
                        name="variantId"
                        value={item.variantId}
                      />
                      <input type="hidden" name="mode" value="set" />
                      <button
                        type="submit"
                        name="quantity"
                        value={Math.max(0, item.quantity - 1)}
                        disabled={marketMismatch}
                        aria-label={shopping("decreaseQuantity", {
                          product: item.title,
                        })}
                      >
                        −
                      </button>
                      <bdi>
                        {new Intl.NumberFormat(locale).format(item.quantity)}
                      </bdi>
                      <button
                        type="submit"
                        name="quantity"
                        value={Math.min(100, item.quantity + 1)}
                        disabled={
                          marketMismatch ||
                          quoteUnavailable ||
                          item.quantity >= 100
                        }
                        aria-label={shopping("increaseQuantity", {
                          product: item.title,
                        })}
                      >
                        ＋
                      </button>
                      <button
                        type="submit"
                        name="quantity"
                        value="0"
                        disabled={marketMismatch}
                        className="moda-drawer-remove"
                      >
                        {shopping("remove")}
                      </button>
                    </CommerceForm>
                  )}
                </div>
              </article>
            ))
          ) : (
            <p>{t("empty")}</p>
          ))}
        {drawerReady && items.length > 5 && (
          <p>{t("moreCartItems", { count: items.length - 5 })}</p>
        )}
        {drawerReady && subtotal && (
          <p className="moda-drawer-total">
            {t("subtotal")}
            <Iso>{subtotal}</Iso>
          </p>
        )}
        {drawerReady && total && (
          <p className="moda-drawer-total">
            {t("estimate")}
            <Iso>{total}</Iso>
          </p>
        )}
        <Link
          className="button"
          href={storefrontPath(locale, marketCode, "cart")}
          onClick={() => dialog.current?.close()}
        >
          {t("viewCart")}
        </Link>
      </dialog>
    </>
  );
}
