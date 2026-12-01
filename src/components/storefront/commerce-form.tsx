"use client";
import { useOnline } from "@/components/pwa/online";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { useTranslations } from "next-intl";
import {
  beginCartIdentityChange,
  finishCartIdentityChange,
  captureCartBadgeMutation,
  publishCartBadge,
} from "./cart-badge-store";
import type { CartBadgeSnapshot } from "@/modules/cart/badge-contract";
export type CommerceResult = {
  cartSnapshot?: CartBadgeSnapshot;
  error?: string;
  url?: string;
  ok?: boolean;
  partial?: { succeeded: number; failed: number };
};
export function CommerceForm({
  action,
  children,
  className = "grid gap-4",
  identityChange = false,
}: {
  action: (form: FormData) => Promise<CommerceResult>;
  children: React.ReactNode;
  className?: string;
  identityChange?: boolean;
}) {
  const online = useOnline(),
    pwa = useTranslations("pwa");
  const [state, submit, pending] = useActionState(
      async (_: CommerceResult, form: FormData) => {
        if (!navigator.onLine) return { error: "OFFLINE" };
        const ticket = captureCartBadgeMutation();
        if (identityChange) beginCartIdentityChange();
        try {
          const result = await action(form);
          if (result.ok && result.cartSnapshot)
            publishCartBadge(result.cartSnapshot, ticket);
          return result;
        } catch (error) {
          if (isRedirectError(error)) throw error;
          return { error: "REQUEST_FAILED" };
        } finally {
          if (identityChange) finishCartIdentityChange();
        }
      },
      {},
    ),
    router = useRouter(),
    t = useTranslations("commerce");
  useEffect(() => {
    if (state.url) router.push(state.url);
    else if (state.ok) router.refresh();
  }, [state, router]);
  return (
    <form action={submit} className={className}>
      <fieldset disabled={pending || !online} className="contents">
        {children}
      </fieldset>
      {!online && <p role="status">{pwa("onlineRequired")}</p>}
      {pending && <p role="status">{t("working")}</p>}
      {state.partial && <p role="status">{t("bulkResult", state.partial)}</p>}
      {state.error && (
        <p role="alert" className="text-error">
          {t.has(`errors.${state.error}`)
            ? t(`errors.${state.error}`)
            : t("errors.REQUEST_FAILED")}
        </p>
      )}
      {state.ok && !state.url && (
        <p role="status" className="text-success">
          {t("saved")}
        </p>
      )}
    </form>
  );
}
