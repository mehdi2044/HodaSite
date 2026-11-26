"use client";
import {
  beginCartIdentityChange,
  finishCartIdentityChange,
} from "./cart-badge-store";

/** Auth.js still owns the HttpOnly session. This form only invalidates display. */
export function CartIdentityForm({
  action,
  children,
}: {
  action: (form: FormData) => Promise<void>;
  children: React.ReactNode;
}) {
  return (
    <form
      action={async (form) => {
        beginCartIdentityChange();
        try {
          await action(form);
        } finally {
          finishCartIdentityChange();
        }
      }}
    >
      {children}
    </form>
  );
}
