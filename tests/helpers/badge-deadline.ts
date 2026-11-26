/** Event timestamps, not polling intervals. Deadline is inclusive and unchanged. */
export function badgeWithinDeadline(clickMs: number, domMs: number) {
  return (
    Number.isFinite(clickMs) &&
    Number.isFinite(domMs) &&
    domMs >= clickMs &&
    domMs - clickMs <= 5000
  );
}

/** Install before the trusted purchase click; resolves at the first DOM change. */
export function armBadgeDeadline(expected: string) {
  const verdict = new Promise<{
    pass: boolean;
    clickMs: number;
    domMs: number | null;
  }>((resolve) => {
    let clickMs = 0,
      timer: ReturnType<typeof setTimeout>;
    const observer = new MutationObserver(() => {
      if (
        clickMs &&
        document.querySelector(".storefront-cart-toggle bdi")?.textContent ===
          expected
      ) {
        const domMs = performance.timeOrigin + performance.now();
        finish({ pass: domMs - clickMs <= 5000, clickMs, domMs });
      }
    });
    const finish = (value: {
      pass: boolean;
      clickMs: number;
      domMs: number | null;
    }) => {
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("click", click, true);
      resolve(value);
    };
    const click = (event: MouseEvent) => {
      if (
        !event.isTrusted ||
        !(event.target as Element).closest(".editorial-total button")
      )
        return;
      clickMs = performance.timeOrigin + performance.now();
      timer = setTimeout(
        () => finish({ pass: false, clickMs, domMs: null }),
        5000,
      );
      observer.observe(document.querySelector(".storefront-cart-toggle")!, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    };
    document.addEventListener("click", click, true);
  });
  (window as typeof window & { badgeVerdict?: typeof verdict }).badgeVerdict =
    verdict;
}
