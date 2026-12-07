"use client";

import * as React from "react";

import Link from "next/link";

import { t } from "@/i18n";
import { api } from "@/lib/api";
import { setVisibleInterval } from "@/lib/polling";

// Sidebar chip that appears whenever interception approvals are waiting, so a
// stalled task is visible from every screen — plus a desktop notification when
// a new approval arrives (best effort; the webview may not support it).
export function PendingApprovalsChip() {
  const [count, setCount] = React.useState(0);
  const prevRef = React.useRef(0);

  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const pend = await api.interceptPending();
        if (!alive) return;
        const n = pend.length;
        if (n > prevRef.current) {
          try {
            if ("Notification" in window) {
              if (Notification.permission === "granted") {
                new Notification(t("Approval pending"), {
                  body: t("{count} interception approval(s) are waiting", { count: n }),
                });
              } else if (Notification.permission === "default") {
                void Notification.requestPermission();
              }
            }
          } catch {
            /* notifications unsupported in this webview */
          }
        }
        prevRef.current = n;
        setCount(n);
      } catch {
        /* transient errors — next poll retries */
      }
    };
    void load();
    const stop = setVisibleInterval(load, 5000);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  if (count === 0) return null;

  return (
    <Link
      href="/console"
      className="mx-2 mb-1 flex items-center justify-between rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs font-semibold text-amber-400 hover:bg-amber-500/20"
    >
      <span>{t("Pending approvals")}</span>
      <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-black">{count}</span>
    </Link>
  );
}
