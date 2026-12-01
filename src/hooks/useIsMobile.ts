"use client";

import { useLayoutEffect, useState } from "react";

/** Même seuil que le breakpoint `md` de Tailwind : en dessous de 768px, la barre latérale
 *  devient un tiroir hors écran. useLayoutEffect plutôt que useEffect : la valeur est
 *  corrigée avant la première peinture, sans afficher un instant la mise en page bureau. */
const MOBILE_QUERY = "(max-width: 767px)";

export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);

  useLayoutEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_QUERY);
    const update = () => setIsMobile(mediaQuery.matches);
    update();
    mediaQuery.addEventListener("change", update);
    return () => mediaQuery.removeEventListener("change", update);
  }, []);

  return isMobile;
}
