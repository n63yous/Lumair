import { Download, Loader2 } from "lucide-react";
import { installDriverNow, useStore } from "../lib/store";
import { Button } from "./ui";

/** Installs the PawnIO driver from inside LUMAIR (pinned official release, hash-checked, admin prompt). */
export function PawnioButton() {
  const busy = useStore((s) => s.driverBusy);
  return (
    <Button size="sm" variant="primary" disabled={busy} onClick={installDriverNow}
      icon={busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}>
      {busy ? "Installing PawnIO…" : "Install PawnIO"}
    </Button>
  );
}
