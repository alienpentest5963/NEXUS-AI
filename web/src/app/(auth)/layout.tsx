"use client";

import type { ReactNode } from "react";

import { LOCALES, locale, setLocale, t } from "@/i18n";

export default function AuthLayout({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <select
        aria-label={t("Language")}
        className="fixed top-4 right-4 z-10 rounded-md border bg-background px-2 py-1 text-sm"
        value={locale}
        onChange={(event) => {
          const selected = LOCALES.find(({ code }) => code === event.target.value);
          if (selected) setLocale(selected.code);
        }}
      >
        {LOCALES.map(({ code, label }) => (
          <option key={code} value={code} lang={code}>
            {label}
          </option>
        ))}
      </select>
      {children}
    </>
  );
}
