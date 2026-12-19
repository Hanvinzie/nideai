"use client";

import { ExternalLink, MapPin, Search } from "lucide-react";
import type { PlaceCard as PlaceCardType } from "@app/shared-contracts";
import { isSafeHttpsUrl } from "./persona-meta";

type PlaceCardProps = {
  place: PlaceCardType;
};

export function PlaceCard({ place }: PlaceCardProps) {
  const safeUrl = isSafeHttpsUrl(place.maps_url) ? place.maps_url : null;
  const isSearchFallback =
    place.place_id === "search" || place.name.toLowerCase().startsWith("cari ");

  return (
    <div className="mt-2 w-full max-w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900 dark:border-zinc-700/80 dark:bg-zinc-950/70 dark:text-zinc-100">
      <div className="flex min-w-0 items-start gap-2.5 p-3">
        <div
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            isSearchFallback
              ? "bg-amber-500/15 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400"
              : "bg-emerald-500/15 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400"
          }`}
        >
          {isSearchFallback ? (
            <Search className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MapPin className="h-4 w-4" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1 overflow-hidden">
          <p className="truncate text-[13px] font-semibold leading-snug text-zinc-900 dark:text-zinc-100">
            {place.name}
          </p>
          <p className="mt-0.5 break-words text-xs leading-snug text-zinc-600 [overflow-wrap:anywhere] dark:text-zinc-400">
            {place.short_address}
          </p>
          <span className="mt-1.5 inline-flex max-w-full items-center truncate rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
            {place.category}
          </span>
        </div>
      </div>

      {safeUrl ? (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full min-w-0 items-center justify-center gap-1.5 border-t border-zinc-200 bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 active:bg-emerald-700 dark:border-zinc-800"
        >
          <span className="truncate">Buka di Google Maps</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </a>
      ) : (
        <div className="truncate border-t border-zinc-200 px-3 py-2 text-center text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          Tautan lokasi tidak tersedia
        </div>
      )}
    </div>
  );
}
