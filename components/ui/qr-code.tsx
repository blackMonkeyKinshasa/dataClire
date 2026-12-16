"use client";

import { useMemo } from "react";
import QRCode from "qrcode";
import { cn } from "@/lib/utils";

/**
 * QR code en SVG, dessiné ici (aucun HTML injecté). Toujours noir sur blanc, avec sa
 * marge de 4 modules : c'est ce que les appareils photo lisent le mieux, quel que soit
 * le thème de l'application.
 */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
    let d = "";
    for (let y = 0; y < modules.size; y += 1) {
      for (let x = 0; x < modules.size; x += 1) {
        if (modules.get(x, y)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
      }
    }
    return { size: modules.size + 8, path: d };
  }, [value]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={cn("size-40 rounded-lg bg-white", className)}
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
