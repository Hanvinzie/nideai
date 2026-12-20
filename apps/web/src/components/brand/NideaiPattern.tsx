"use client";

type NideaiPatternProps = {
  className?: string;
  intensity?: "subtle" | "medium";
};

/**
 * Signature Nideai geometric pattern:
 * Precision architectural dot-grid interlaced with dual rounded signal paths
 * symbolizing two parallel rooms (Board Meeting & Tongkrongan) in quiet rhythm.
 */
export function NideaiPattern({
  className = "",
  intensity = "subtle",
}: NideaiPatternProps) {
  const strokeOpacity = intensity === "medium" ? "0.18" : "0.1";
  const dotOpacity = intensity === "medium" ? "0.22" : "0.13";
  const accentOpacity = intensity === "medium" ? "0.38" : "0.22";

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
    >
      <svg
        className="h-full w-full text-zinc-700 dark:text-zinc-300"
        xmlns="http://www.w3.org/2000/svg"
        width="100%"
        height="100%"
      >
        <defs>
          <pattern
            id={`nideai-pattern-${intensity}`}
            width="96"
            height="96"
            patternUnits="userSpaceOnUse"
          >
            {/* Subtle architectural crosshairs & dot matrix */}
            <circle cx="0" cy="0" r="1.2" fill="currentColor" opacity={dotOpacity} />
            <circle cx="48" cy="0" r="1" fill="currentColor" opacity={dotOpacity} />
            <circle cx="96" cy="0" r="1.2" fill="currentColor" opacity={dotOpacity} />
            <circle cx="0" cy="48" r="1" fill="currentColor" opacity={dotOpacity} />
            <circle cx="96" cy="48" r="1" fill="currentColor" opacity={dotOpacity} />
            <circle cx="0" cy="96" r="1.2" fill="currentColor" opacity={dotOpacity} />
            <circle cx="48" cy="96" r="1" fill="currentColor" opacity={dotOpacity} />
            <circle cx="96" cy="96" r="1.2" fill="currentColor" opacity={dotOpacity} />

            {/* Dual rounded conversation-node motif (Board + Tongkrongan) */}
            <rect
              x="16"
              y="20"
              width="40"
              height="24"
              rx="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              opacity={strokeOpacity}
            />
            <rect
              x="40"
              y="52"
              width="40"
              height="24"
              rx="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              opacity={strokeOpacity}
            />

            {/* Connecting rhythm arc between the two rooms */}
            <path
              d="M56 32 C 68 32, 68 52, 60 52"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.9"
              strokeDasharray="2 3"
              opacity={strokeOpacity}
            />

            {/* Quiet dual-color signal nodes */}
            <circle cx="28" cy="32" r="2" fill="#5b6ee0" opacity={accentOpacity} />
            <circle cx="36" cy="32" r="1.4" fill="currentColor" opacity={dotOpacity} />
            <circle cx="68" cy="64" r="2" fill="#1e9e77" opacity={accentOpacity} />
            <circle cx="60" cy="64" r="1.4" fill="currentColor" opacity={dotOpacity} />
          </pattern>

          <radialGradient id="nideai-vignette" cx="50%" cy="48%" r="68%">
            <stop offset="0%" stopColor="white" stopOpacity="1" />
            <stop offset="72%" stopColor="white" stopOpacity="0.58" />
            <stop offset="100%" stopColor="white" stopOpacity="0.06" />
          </radialGradient>
          <mask id={`nideai-mask-${intensity}`}>
            <rect width="100%" height="100%" fill="url(#nideai-vignette)" />
          </mask>
        </defs>

        <rect
          width="100%"
          height="100%"
          fill={`url(#nideai-pattern-${intensity})`}
          mask={`url(#nideai-mask-${intensity})`}
        />
      </svg>
    </div>
  );
}

/**
 * Minimal dual-node brand mark matching the Nideai signature pattern.
 */
export function NideaiMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="3"
        y="5"
        width="18"
        height="11"
        rx="5.5"
        fill="#5b6ee0"
      />
      <rect
        x="11"
        y="16"
        width="18"
        height="11"
        rx="5.5"
        fill="#1e9e77"
      />
      <circle cx="9.5" cy="10.5" r="1.6" fill="#faf9f6" opacity="0.9" />
      <circle cx="22.5" cy="21.5" r="1.6" fill="#faf9f6" opacity="0.9" />
    </svg>
  );
}
