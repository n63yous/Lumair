import { openSupport } from "../lib/api";
import { toast } from "../lib/store";
import { cx } from "./ui";

/**
 * "Buy me a coffee" button, drawn locally in the official style (no script or image is loaded from the internet).
 * Clicking opens https://www.buymeacoffee.com/Lumair in the default browser.
 */
export function CoffeeButton({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <button
      onClick={() => openSupport().catch(() => toast("error", "Couldn't open the browser", "Visit buymeacoffee.com/Lumair"))}
      title="Support LUMAIR on buymeacoffee.com/Lumair (opens your browser)"
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-black bg-[#FFDD00] text-black transition-transform hover:-translate-y-px hover:shadow-[0_4px_12px_rgba(255,221,0,0.25)] active:translate-y-0",
        compact ? "h-9 w-9 text-[17px]" : "h-10 px-4",
        className,
      )}
    >
      <span aria-hidden className={compact ? "" : "text-[18px]"}>☕</span>
      {!compact && <span style={{ fontFamily: "Cookie, cursive" }} className="text-[22px] leading-none">Buy me a coffee</span>}
      {compact && <span className="sr-only">Buy me a coffee</span>}
    </button>
  );
}
