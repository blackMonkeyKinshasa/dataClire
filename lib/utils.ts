import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { numberLocale } from "@/lib/i18n";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function uid(prefix = "id") {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export function formatNumber(value: number, digits = 1) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(numberLocale(), {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);
}

export function formatDateTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(numberLocale(), {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function downloadText(filename: string, content: string | string[], mime = "text/plain") {
  // BOM UTF-8 pour les CSV : sans lui, Excel lit le fichier en ANSI (« Âge » → « Ã‚ge »).
  const body = Array.isArray(content) ? content : [content];
  const parts = mime === "text/csv" ? ["﻿", ...body] : body;
  downloadBlob(filename, new Blob(parts, { type: `${mime};charset=utf-8` }));
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Révocation différée : Firefox / Safari abandonnent le téléchargement si l'URL
  // est révoquée dans la même tâche que le clic.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const en = numberLocale() === "en-US";
  if (bytes < 1024) return `${bytes} ${en ? "B" : "o"}`;
  const units = en ? ["KB", "MB", "GB"] : ["Ko", "Mo", "Go"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${formatNumber(value, value < 10 ? 1 : 0)} ${units[unit]}`;
}

export function nowIso() {
  return new Date().toISOString();
}

/** Échappe un texte libre avant de l'insérer dans du HTML généré (exports). */
export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
