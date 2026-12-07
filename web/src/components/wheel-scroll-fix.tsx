"use client";

import { useEffect } from "react";

// In the Wails desktop shell (WebKitGTK) the mouse wheel never scrolls the
// page in this environment — only dragging the scrollbar works. Work around
// it at the app level: on every wheel event, find the innermost scrollable
// ancestor of the event target and scroll it manually, chaining outward
// when that element cannot move any further in the wheel direction.
export function WheelScrollFix() {
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return; // leave pinch-zoom / ctrl-wheel alone
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? window.innerHeight : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (dx === 0 && dy === 0) return;

      let el: HTMLElement | null = e.target as HTMLElement;
      while (el && el !== document.body && el !== document.documentElement) {
        const style = getComputedStyle(el);
        const canY =
          (style.overflowY === "auto" || style.overflowY === "scroll") && el.scrollHeight > el.clientHeight;
        const canX =
          (style.overflowX === "auto" || style.overflowX === "scroll") && el.scrollWidth > el.clientWidth;
        let used = false;
        if (canY && dy !== 0) {
          const before = el.scrollTop;
          el.scrollTop += dy;
          used = el.scrollTop !== before;
        }
        if (!used && canX && dx !== 0) {
          const before = el.scrollLeft;
          el.scrollLeft += dx;
          used = el.scrollLeft !== before;
        }
        if (used) {
          e.preventDefault();
          return;
        }
        el = el.parentElement;
      }

      const doc = document.scrollingElement as HTMLElement | null;
      if (doc && dy !== 0) {
        const before = doc.scrollTop;
        doc.scrollTop += dy;
        if (doc.scrollTop !== before) e.preventDefault();
      }
    };

    document.addEventListener("wheel", onWheel, { passive: false });
    return () => document.removeEventListener("wheel", onWheel);
  }, []);

  return null;
}
