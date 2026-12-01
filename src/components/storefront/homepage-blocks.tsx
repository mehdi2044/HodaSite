import {
  selectHomepageLooks,
  homepageLookPhotoIds,
  chooseHomepageArticle,
} from "@/modules/editorial/home-selection";
import {
  homepageWeeklyLooks,
  homepagePublishedLooks,
  homepagePublishedArticles,
} from "@/modules/editorial/homepage-queries";
import { HomeCuratedShop } from "./home-curated-shop";
import type { ReactNode } from "react";
import { SceneArt } from "./scene-art";
import { LiveHomepage } from "./live-homepage";
import { ModaHomepageBlock } from "./moda-homepage-block";
import { isModa4Block } from "@/modules/content/moda4-contracts";
import { ShoppableScene } from "./shoppable-scene";
import { resolveShoppableScene } from "@/modules/content/scenes/resolve";
import { ShopLook } from "./shop-look";
import { SpatialHero } from "./spatial-hero";
import { seoPath } from "@/lib/seo-urls";
import { getDisplayPrices, getVariantDisplayPrices } from "@/modules/pricing";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { storefrontHref } from "@/modules/content/storefront-links";
import { db } from "@/lib/db";
import { ResponsiveImage, isDemoFashionMedia } from "./responsive-image";
import { localizedValue, type HomepageBlock } from "@/modules/content/homepage";
import { homepageProducts } from "@/modules/content/homepage-products";
import { ProductCard } from "./product-card";

import { homeFidelityProfile } from "@/modules/content/home-fidelity-profile";

type Locale = "fa" | "tr" | "en";

export async function HomepageBlocks({
  blocks,
  locale,
  market,
  preview = false,
}: {
  blocks: HomepageBlock[];
  preview?: boolean;
  locale: Locale;
  market: {
    id: string;
    code: string;
    currency: string;
    markupPercent: { toString(): string };
    roundingRule: unknown;
  };
}) {
  blocks = blocks.filter((block) => block.enabled !== false);
  const t = await getTranslations("shopping");
  const mediaIds = [
    ...new Set(
      blocks.flatMap((block) =>
        (block.type === "Hero" || block.type === "Banner") && block.mediaId
          ? [block.mediaId]
          : [],
      ),
    ),
  ];
  const [media, productRows, categories, sceneViews] = await Promise.all([
    mediaIds.length
      ? await db.media.findMany({
          where: {
            id: { in: mediaIds },
            kind: "image",
            status: "READY",
            deletedAt: null,
          },
        })
      : [],
    Promise.all(
      blocks.map((block) =>
        block.type === "ProductStrip"
          ? homepageProducts(market.id, locale, block.source)
          : Promise.resolve(null),
      ),
    ),
    db.category.findMany({
      where: { deletedAt: null, parentId: null },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      take: 12,
      include: { media: true },
    }),
    Promise.all(
      blocks.map((block) =>
        "scene" in block &&
        block.scene &&
        !(block.type === "ShopLook" && block.curatedLookIds !== undefined)
          ? resolveShoppableScene(block.scene, market, locale, {
              adminPreview: preview,
            })
          : Promise.resolve(null),
      ),
    ),
  ]);
  const mediaById = new Map(media.map((item) => [item.id, item]));
  const spotlight = blocks.find((block) => block.type === "EditorialSpotlight");
  const [publishedLooks, weeklyRows, publishedArticles] = await Promise.all([
    blocks.some(
      (block) =>
        block.type === "ShopLook" ||
        block.type === "Lookbook" ||
        block.type === "EditorialSpotlight",
    )
      ? homepagePublishedLooks(market.id)
      : [],
    spotlight ? homepageWeeklyLooks(market.id) : [],
    spotlight ? homepagePublishedArticles(market.id) : [],
  ]);
  const weekly = weeklyRows
    .filter(({ row }) => row.slot === "MAIN")
    .map(({ look }) => look);
  const weeklyLookIds = weekly.map((look) => look.id);
  const requestedShopIds = blocks.flatMap((block) =>
    block.type === "ShopLook" ? (block.curatedLookIds ?? []) : [],
  );
  const shopLooks = selectHomepageLooks(
    requestedShopIds,
    publishedLooks.filter((look) => look.visual.mode === "PHOTO"),
    weeklyLookIds,
  );
  const shopLookIds = shopLooks.map((look) => look.id);
  const editorialPhotoIds = [...shopLooks, ...weekly].flatMap(
    homepageLookPhotoIds,
  );
  const selectedArticle =
    spotlight?.type === "EditorialSpotlight"
      ? chooseHomepageArticle(
          publishedArticles,
          spotlight.articleId,
          shopLookIds,
          editorialPhotoIds,
        )
      : undefined;
  const bookExcludedPhotos = selectedArticle
    ? [
        selectedArticle.body.mediaId,
        ...(selectedArticle.body.mobileMediaId
          ? [selectedArticle.body.mobileMediaId]
          : []),
      ]
    : [];
  const firstLookbook = blocks.findIndex((block) => block.type === "Lookbook");
  const listingProducts = productRows.flatMap((rows) => rows?.items ?? []);
  const [prices, variantPrices] = await Promise.all([
    getDisplayPrices(listingProducts, market),
    getVariantDisplayPrices(listingProducts, market),
  ]);
  return (
    <LiveHomepage
      preview={preview}
      fidelityProfile={homeFidelityProfile(blocks)}
    >
      <HomepageLayout
        locale={locale}
        leadingHero={blocks[0]?.type === "HeroSlider"}
      >
        {blocks.map((block, index) => {
          if (isModa4Block(block))
            return (
              <ModaHomepageBlock
                key={block.id}
                block={block}
                locale={locale}
                market={market}
                first={index === 0}
                preview={preview}
                anchor={index === firstLookbook ? "lookbook" : undefined}
                excludedLookIds={[...weeklyLookIds, ...shopLookIds]}
                excludedLookMediaIds={bookExcludedPhotos}
                spotlightExcludedTopicIds={shopLookIds}
                spotlightExcludedPhotoIds={editorialPhotoIds}
              />
            );
          if (block.type === "ShopLook" && block.curatedLookIds !== undefined)
            return (
              <HomeCuratedShop
                key={block.id ?? index}
                block={{
                  ...block,
                  curatedLookIds: block.curatedLookIds.filter((id) =>
                    shopLookIds.includes(id),
                  ),
                }}
                locale={locale}
                marketCode={market.code}
                preview={preview}
                excludedIds={weeklyLookIds}
              />
            );
          if (sceneViews[index] && block.type === "Banner")
            return (
              <section key={block.id} className="moda-editorial-banner">
                <SceneArt view={sceneViews[index]!} locale={locale} />
                <h2>{localizedValue(block.title, locale)}</h2>
                {block.ctaUrl && (
                  <Link
                    data-moda4-cta=""
                    className="button"
                    href={storefrontHref(block.ctaUrl, locale)}
                  >
                    {localizedValue(block.ctaLabel, locale)}
                  </Link>
                )}
              </section>
            );
          if (sceneViews[index])
            return (
              <ShoppableScene
                presentation={
                  block.type === "ShopLook"
                    ? "look"
                    : block.type === "Hero"
                      ? "hero"
                      : undefined
                }
                key={sceneViews[index]!.id}
                view={sceneViews[index]!}
                locale={locale}
                preview={preview}
                poll={false}
                first={index === 0}
                body={
                  "body" in block
                    ? localizedValue(block.body, locale)
                    : undefined
                }
                cta={
                  "ctaUrl" in block && block.ctaUrl
                    ? {
                        href: storefrontHref(block.ctaUrl, locale),
                        label: localizedValue(block.ctaLabel, locale),
                      }
                    : undefined
                }
              />
            );
          if (block.type === "ShopLook")
            return (
              <div className="shell" key={index}>
                <ShopLook
                  block={block}
                  locale={locale}
                  market={market}
                  preview={preview}
                />
              </div>
            );
          if (
            block.type === "Hero" &&
            block.layout === "spatial" &&
            categories.length > 0
          )
            return (
              <SpatialHero
                key={index}
                block={block}
                departments={categories.slice(0, 4)}
                campaignImage={
                  block.mediaId ? mediaById.get(block.mediaId) : undefined
                }
                locale={locale}
                marketCode={market.code}
                first={index === 0}
              />
            );
          if (block.type === "Hero" || block.type === "Banner") {
            const image = block.mediaId
              ? mediaById.get(block.mediaId)
              : undefined;
            return (
              <section
                key={index}
                className={`shop-hero ${image ? "shop-hero-with-image" : "shop-hero-text"} ${block.type === "Hero" ? "shop-editorial-hero" : ""}`}
                data-testid={
                  block.type === "Hero" ? "storefront-hero" : undefined
                }
              >
                {image && (
                  <ResponsiveImage
                    media={image}
                    locale={locale}
                    sizes="(min-width:1024px) 50vw, 100vw"
                    priority={index === 0}
                    role="hero"
                    className="shop-hero-image"
                  />
                )}
                <div className="shell shop-hero-content">
                  {isDemoFashionMedia(image) && (
                    <p className="shop-eyebrow">{t("collectionPreview")}</p>
                  )}
                  {block.type === "Hero" && index === 0 ? (
                    <h1 className="max-w-3xl text-4xl font-semibold leading-tight tracking-tight md:text-7xl">
                      {localizedValue(block.title, locale)}
                    </h1>
                  ) : (
                    <h2 className="max-w-3xl text-4xl font-semibold leading-tight tracking-tight md:text-6xl">
                      {localizedValue(block.title, locale)}
                    </h2>
                  )}
                  <p className="mt-3 max-w-2xl text-lg">
                    {localizedValue(block.body, locale)}
                  </p>
                  {block.ctaUrl && localizedValue(block.ctaLabel, locale) && (
                    <Link
                      className="button mt-7 inline-flex w-fit items-center font-semibold shadow-lg"
                      href={storefrontHref(block.ctaUrl, locale)}
                    >
                      {localizedValue(block.ctaLabel, locale)}
                    </Link>
                  )}
                  {isDemoFashionMedia(image) && (
                    <span className="shop-demo-caption">{t("demoImage")}</span>
                  )}
                </div>
              </section>
            );
          }
          if (block.type === "ProductStrip")
            return (
              <section
                key={index}
                className="shell shop-home-section"
                data-testid="home-product-strip"
              >
                <div className="shop-section-heading">
                  <span className="shop-section-number" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
                    {localizedValue(block.title, locale)}
                  </h2>
                  {block.source.mode === "latest" && (
                    <Link
                      className="shop-section-link"
                      href={`/${locale}/search`}
                    >
                      {t("viewAll")}
                      <span aria-hidden="true">↗</span>
                    </Link>
                  )}
                </div>
                {!productRows[index]?.items.length && (
                  <p className="shop-inline-empty">{t("emptyCollection")}</p>
                )}
                <div className="shop-product-rail">
                  {productRows[index]?.items
                    .slice(0, block.source.limit)
                    .map((product) => (
                      <ProductCard
                        readOnly={preview}
                        key={product.id}
                        product={{
                          ...product,
                          displayPrice: prices.get(product.id),
                        }}
                        variantPrices={variantPrices}
                        locale={locale}
                        market={market}
                      />
                    ))}
                </div>
              </section>
            );
          if (block.type === "CategoryCards")
            return (
              <section
                key={index}
                className="shell shop-home-section shop-category-section"
                data-testid="home-categories"
              >
                <div className="shop-section-heading">
                  <span className="shop-section-number" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
                    {localizedValue(block.title, locale)}
                  </h2>
                </div>
                {!categories.length && (
                  <p className="shop-inline-empty">{t("emptyCategories")}</p>
                )}
                <div className="shop-category-grid">
                  {categories
                    .slice(0, block.source.limit)
                    .map((category, categoryIndex) => (
                      <Link
                        key={category.id}
                        href={seoPath(
                          locale,
                          market.code,
                          "c",
                          localizedValue(
                            category.slugI18n as Record<Locale, string>,
                            locale,
                          ),
                        )}
                        className="shop-category-card group"
                        aria-label={localizedValue(
                          category.titleI18n as Record<Locale, string>,
                          locale,
                        )}
                      >
                        <div className="shop-category-plane">
                          {category.media &&
                            category.media.status === "READY" &&
                            !category.media.deletedAt && (
                              <ResponsiveImage
                                media={category.media}
                                locale={locale}
                                sizes="(max-width:640px) 50vw,25vw"
                                role="editorial"
                                className="shop-category-image"
                                imgClassName="h-full w-full object-cover"
                              />
                            )}
                        </div>
                        <h3 className="shop-category-name">
                          <span
                            className="shop-category-number"
                            aria-hidden="true"
                          >
                            {String(categoryIndex + 1).padStart(2, "0")}
                          </span>
                          <span>
                            {localizedValue(
                              category.titleI18n as Record<Locale, string>,
                              locale,
                            )}
                          </span>
                        </h3>
                      </Link>
                    ))}
                </div>
              </section>
            );
          if (block.type === "TrustBar")
            return (
              <section key={index} className="shop-service-strip">
                <div className="shell shop-service-grid">
                  {block.items.map((item, itemIndex) => (
                    <p key={itemIndex} className="shop-service-item">
                      <span aria-hidden="true">
                        {String(itemIndex + 1).padStart(2, "0")}
                      </span>
                      {localizedValue(item, locale)}
                    </p>
                  ))}
                </div>
              </section>
            );
          return (
            <section key={index} className="shell shop-home-section">
              <p className="mx-auto max-w-3xl whitespace-pre-wrap text-lg leading-9 text-muted md:text-xl">
                {localizedValue(block.text, locale)}
              </p>
            </section>
          );
        })}
      </HomepageLayout>
    </LiveHomepage>
  );
}

function HomepageLayout({
  children,
  locale,
  leadingHero,
}: {
  children: ReactNode[];
  locale: string;
  leadingHero: boolean;
}) {
  return (
    <main
      className="shop-homepage"
      dir={locale === "fa" ? "rtl" : "ltr"}
      data-m4-leading-hero={leadingHero || undefined}
    >
      {leadingHero ? (
        <>
          {children[0]}
          <div className="m4-home-remainder">{children.slice(1)}</div>
        </>
      ) : (
        children
      )}
    </main>
  );
}
