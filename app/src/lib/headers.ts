/**
 * Fan header labels as printed on motherboards, per brand. The fan chip only numbers its channels and doesn't say
 * which physical header each one is, so LUMAIR never assigns these by itself: after "Identify" spins a fan, the
 * person picks the header it's plugged into.
 */
const BRANDS: Record<string, string[]> = {
  ASUS: ["CPU_FAN", "CPU_OPT", "AIO_PUMP", "W_PUMP+", "CHA_FAN1", "CHA_FAN2", "CHA_FAN3", "CHA_FAN4", "CHA_FAN5", "M.2_FAN"],
  GIGABYTE: ["CPU_FAN", "CPU_OPT", "SYS_FAN1", "SYS_FAN2", "SYS_FAN3", "SYS_FAN4", "SYS_FAN5_PUMP", "SYS_FAN6_PUMP"],
  MSI: ["CPU_FAN1", "PUMP_FAN1", "SYS_FAN1", "SYS_FAN2", "SYS_FAN3", "SYS_FAN4", "SYS_FAN5", "SYS_FAN6"],
  ASROCK: ["CPU_FAN1", "CPU_FAN2/WP", "AIO_PUMP", "CHA_FAN1", "CHA_FAN2", "CHA_FAN3", "CHA_FAN4/WP", "CHA_FAN5"],
};
const GENERIC = ["CPU fan", "CPU optional fan", "Pump", "Case fan 1", "Case fan 2", "Case fan 3", "Case fan 4", "Case fan 5"];

/** The header labels for a board maker (from the motherboard device's manufacturer or name). */
export function headerLabels(maker: string): string[] {
  const m = maker.toUpperCase();
  if (m.includes("ASUS") || m.includes("ASUSTEK")) return BRANDS.ASUS;
  if (m.includes("GIGABYTE") || m.includes("AORUS")) return BRANDS.GIGABYTE;
  if (m.includes("MSI") || m.includes("MICRO-STAR")) return BRANDS.MSI;
  if (m.includes("ASROCK")) return BRANDS.ASROCK;
  return GENERIC;
}

/** Labels that mean a pump header (pumps are never stopped and keep a minimum speed). */
export const isPumpLabel = (label: string) => /PUMP|\/WP|^Pump$/i.test(label);
