/**
 * Site logo (uploaded image or text fallback).
 */
import { Link } from "react-router-dom";
import { useSettings } from "../context/SettingsContext";

/**
 * Shows the light-background logo in light mode and the dark-background logo in dark mode.
 * If only one logo is uploaded it is used in both themes.
 */
export function Logo({ to = "/", on }: { to?: string; on?: "dark" }) {
  const s = useSettings();
  const light = s.logo_path ?? s.logo_dark_path ?? null;
  const dark = s.logo_dark_path ?? s.logo_path ?? null;
  const alt = s.site_name ?? "Padisite";
  const hasBoth = !on && light && dark && light !== dark;
  return (
    <Link
      to={to}
      className="flex items-center gap-2 font-display text-xl font-bold"
    >
      {hasBoth ? (
        <>
          <img src={light!} alt={alt} className="h-8 dark:hidden" />
          <img src={dark!} alt={alt} className="hidden h-8 dark:block" />
        </>
      ) : (
        (on === "dark" ? dark : light) && (
          <img src={(on === "dark" ? dark : light)!} alt={alt} className="h-8" />
        )
      )}{" "}
      {s.site_name}
    </Link>
  );
}
