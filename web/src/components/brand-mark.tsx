import { Network } from "lucide-react";

import { cn } from "@/lib/utils";

type BrandMarkProps = {
  className?: string;
  compact?: boolean;
  inverse?: boolean;
};

export function BrandMark({ className, compact = false, inverse = false }: BrandMarkProps) {
  return (
    <div className={cn("flex items-center gap-3", className)} aria-label="NEXUS ULTIMATE Ai">
      <div
        className={cn(
          "relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl border shadow-lg",
          compact ? "size-9" : "size-20",
          inverse
            ? "border-white/25 bg-white/10 text-white shadow-black/15"
            : "border-primary/25 bg-primary text-primary-foreground shadow-primary/20",
        )}
      >
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.35),transparent_45%)]" />
        <Network className={cn("relative", compact ? "size-5" : "size-10")} strokeWidth={1.7} />
      </div>
      {!compact && (
        <div className={cn("min-w-0 text-left", inverse && "text-white")}>
          <div className="text-xl font-semibold tracking-[0.18em]">NEXUS</div>
          <div
            className={cn(
              "text-xs font-medium tracking-[0.28em]",
              inverse ? "text-white/70" : "text-muted-foreground",
            )}
          >
            ULTIMATE <span className="tracking-normal text-primary">Ai</span>
          </div>
        </div>
      )}
    </div>
  );
}
