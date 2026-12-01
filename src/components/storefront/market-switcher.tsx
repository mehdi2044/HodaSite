"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { parseSeoPath, seoPath, switchedMarketPath } from "@/lib/seo-urls";
import { isMarketContextPath } from "@/lib/storefront-path";
import { invalidateCartDisplayContext } from "./cart-badge-store";

const YEAR = 60 * 60 * 24 * 365;

export function MarketSwitcher({
  current,
  markets,
  ariaLabel,
}: {
  current: string;
  markets: {
    code: string;
    name: string;
    isActive: boolean;
    enabledLocales: string[];
    defaultLocale: string;
  }[];
  ariaLabel: string;
}) {
  const pathname = usePathname();
  // Middleware persists the validated cookie/default on foreground requests.
  // Mount effects must not overwrite a just-selected market with stale props
  // from either the desktop or mobile copy of this control.
  useEffect(() => {
    // Shared layouts survive client navigation. The active canonical route
    // wins over a retained layout prop, without touching background requests.
    const route = parseSeoPath(window.location.pathname);
    if (
      route &&
      markets.some(
        (m) =>
          m.code === route.market &&
          m.isActive &&
          m.enabledLocales.includes(route.locale),
      )
    ) {
      document.cookie = `market=${route.market}; path=/; max-age=${YEAR}`;
      // The locale layout also owns menus, announcements, footer and wishlist
      // context. Crossing markets needs a new document, as the switcher does.
      if (route.market !== current) window.location.reload();
    }
  }, [pathname, markets, current]);
  async function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const code = e.target.value;
    const url = new URL(window.location.href);
    const market = markets.find((m) => m.code === code && m.isActive);
    if (!market) return;
    invalidateCartDisplayContext();
    const route = parseSeoPath(url.pathname);
    const editorial = /^\/(fa|tr|en)\/(looks|magazine)(?:\/|$)/.exec(
      route?.target ?? url.pathname,
    );
    if (editorial) {
      const lang = market.enabledLocales.includes(editorial[1])
        ? editorial[1]
        : market.defaultLocale;
      const kind = editorial[2] === "looks" ? "looks" : "magazine";
      let path = seoPath(lang, code, kind);
      try {
        const query = new URLSearchParams({
          pathname: url.pathname,
          target: lang,
          destination: code,
        });
        const result = await fetch(`/api/catalog/localized-path?${query}`);
        const data: { href?: string } = result.ok ? await result.json() : {};
        if (data.href?.startsWith(path)) path = data.href;
      } catch {
        // The destination listing remains reachable when the slug lookup fails.
      }
      url.pathname = path;
      for (const key of ["min", "max", "market", "story"])
        url.searchParams.delete(key);
      window.location.assign(url);
      return;
    }
    document.cookie = `market=${code}; path=/; max-age=${YEAR}`;
    const path = switchedMarketPath(url.pathname, market);
    if (path) {
      url.pathname = path;
      url.searchParams.delete("market");
      window.location.assign(url);
      return;
    }
    if (isMarketContextPath(url.pathname)) {
      url.searchParams.set("market", code);
      window.location.assign(url);
      return;
    }
    // A hard reload lets the middleware re-run the enabledLocales gate for
    // the newly selected market (it may not offer the current locale).
    window.location.reload();
  }

  return (
    <select
      aria-label={ariaLabel}
      value={current}
      onChange={onChange}
      className="min-h-11 rounded-full border border-black/10 bg-transparent px-3 text-sm"
    >
      {markets
        .filter((m) => m.isActive)
        .map((m) => (
          <option key={m.code} value={m.code}>
            {m.name}
          </option>
        ))}
    </select>
  );
}
