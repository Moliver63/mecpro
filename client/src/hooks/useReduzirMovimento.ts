import { useEffect, useState } from "react";

export const CONSULTA_REDUZIR_MOVIMENTO = "(prefers-reduced-motion: reduce)";

/** true quando o sistema pede "reduzir movimento". Acompanha a mudança ao vivo. Sem matchMedia (SSR/teste): false. */
export function useReduzirMovimento(): boolean {
  const [reduzir, setReduzir] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(CONSULTA_REDUZIR_MOVIMENTO).matches : false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(CONSULTA_REDUZIR_MOVIMENTO);
    const aoMudar = () => setReduzir(m.matches);
    aoMudar();
    m.addEventListener?.("change", aoMudar);
    return () => m.removeEventListener?.("change", aoMudar);
  }, []);
  return reduzir;
}
