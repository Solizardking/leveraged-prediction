"use client";
import { useId } from "react";

/**
 * The lean.trading double cup: a white styrofoam double cup holding a
 * purple pour, with a Solana mark on the label and a ∀ proof coin
 * bobbing on the surface. Pure SVG + CSS keyframes (`.dc-*` in
 * globals.css); all motion stops under prefers-reduced-motion.
 * Gradient/pattern ids get a per-instance suffix so two cups on one
 * page never share defs.
 */
export function DoubleCup({
  label = "LEAN",
  sub = "DOUBLE CUP · PROVED",
  maxWidth = 440,
  className,
}: {
  label?: string;
  sub?: string;
  maxWidth?: number;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (n: string) => `${n}-${uid}`;
  const url = (n: string) => `url(#${id(n)})`;
  const cupPath = "M40 40 L300 40 L268 372 L72 372 Z";
  const outerPath = "M47 80 L293 80 L262 394 L78 394 Z";
  return (
    <svg
      viewBox="0 0 340 420"
      className={className}
      style={{ width: "100%", maxWidth, display: "block", overflow: "visible" }}
      role="img"
      aria-label={`Styrofoam double cup labelled ${label}, with a Solana mark and a ∀ proof coin`}
    >
      <defs>
        <linearGradient id={id("foam")} x1="0" x2="1">
          <stop offset="0" stopColor="#BFC2CC" />
          <stop offset=".2" stopColor="#F5F7FA" />
          <stop offset=".55" stopColor="#FFFFFF" />
          <stop offset=".85" stopColor="#E2E4EA" />
          <stop offset="1" stopColor="#AEB2BD" />
        </linearGradient>
        <linearGradient id={id("sol")} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#9945FF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
        <linearGradient id={id("drank")} x1="0" x2="1">
          <stop offset="0" stopColor="#5A1BC0" />
          <stop offset=".5" stopColor="#9945FF" />
          <stop offset="1" stopColor="#6A22D4" />
        </linearGradient>
        <pattern id={id("beads")} width="7" height="7" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.1" fill="#8E93A1" opacity=".22" />
          <circle cx="5.5" cy="5.5" r=".9" fill="#8E93A1" opacity=".16" />
        </pattern>
        <clipPath id={id("mouth")}>
          <ellipse cx="170" cy="42" rx="119" ry="14" />
        </clipPath>
        <radialGradient id={id("glow")}>
          <stop offset="0" stopColor="#9945FF" stopOpacity=".55" />
          <stop offset=".6" stopColor="#14F195" stopOpacity=".12" />
          <stop offset="1" stopColor="#050507" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="170" cy="230" r="210" fill={url("glow")} />
      <ellipse cx="170" cy="406" rx="112" ry="11" fill="#14F195" opacity=".18" />
      <g className="dc-float">
        <path d={cupPath} fill={url("foam")} />
        <path d={cupPath} fill={url("beads")} />
        <path d={outerPath} fill={url("foam")} />
        <path d={outerPath} fill={url("beads")} />
        <path d="M45 72 L295 72 L294 86 L46 86 Z" fill="#EEF0F4" />
        <path d="M46 86 L294 86" stroke="#AEB2BD" strokeWidth="1.5" />
        <path d="M78 394 L262 394" stroke="#AEB2BD" strokeWidth="2" />
        <ellipse cx="170" cy="40" rx="132" ry="17" fill="#F5F7FA" stroke="#CDD0D8" strokeWidth="2" />
        <g clipPath={url("mouth")}>
          <rect x="40" y="24" width="260" height="40" fill="#34107A" />
          <path className="dc-slosh" d="M10 42 Q50 34 90 42 T170 42 T250 42 T330 42 T410 42 V70 H10 Z" fill={url("drank")} />
          <ellipse className="dc-shimmer" cx="196" cy="40" rx="46" ry="3" fill="#14F195" />
          <g className="dc-ice"><rect x="92" y="30" width="30" height="22" rx="6" fill="#EFE8FF" opacity=".9" /></g>
          <g className="dc-ice" style={{ animationDelay: "-1.4s" }}><rect x="128" y="33" width="24" height="18" rx="5" fill="#E4DAFF" opacity=".85" /></g>
          <circle className="dc-pop" cx="166" cy="46" r="2.5" fill="#D8C2FF" />
          <circle className="dc-pop" cx="250" cy="44" r="2" fill="#B8FFE0" style={{ animationDelay: ".9s" }} />
          <circle className="dc-pop" cx="112" cy="48" r="1.8" fill="#D8C2FF" style={{ animationDelay: "1.6s" }} />
        </g>
        <path className="dc-drip" d="M276 46 q7 0 7 10 v40 q0 9 -7 9 q-7 0 -7 -9 v-40 q0 -10 7 -10 Z" fill={url("drank")} />
        <g className="dc-bob">
          <circle cx="226" cy="26" r="22" fill={url("sol")} />
          <circle cx="226" cy="26" r="17" fill="none" stroke="#050507" strokeWidth="1.5" strokeDasharray="3 3" opacity=".6" />
          <text x="226" y="34" textAnchor="middle" fontFamily="Space Grotesk, sans-serif" fontSize="22" fontWeight="700" fill="#050507">∀</text>
        </g>
        <rect x="104" y="186" width="132" height="100" rx="14" fill="#0B0B12" />
        <g transform="translate(150 200)">
          <path d="M8 0 H40 L32 8 H0 Z" fill={url("sol")} />
          <path d="M0 12 H32 L40 20 H8 Z" fill={url("sol")} />
          <path d="M8 24 H40 L32 32 H0 Z" fill={url("sol")} />
        </g>
        <text x="170" y="258" textAnchor="middle" fontFamily="Space Grotesk, sans-serif" fontSize="26" fontWeight="700" letterSpacing="4" fill={url("sol")}>{label}</text>
        <text x="170" y="274" textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="8.5" letterSpacing="1.6" fill="#A1A6B3">{sub}</text>
      </g>
    </svg>
  );
}

/** The Solana three-bar mark in the purple→green gradient. */
export function SolMark({ size = 24 }: { size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const g = `solmark-${uid}`;
  return (
    <svg width={size * 1.25} height={size} viewBox="0 0 40 32" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#9945FF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
      </defs>
      <path d="M8 0 H40 L32 8 H0 Z" fill={`url(#${g})`} />
      <path d="M0 12 H32 L40 20 H8 Z" fill={`url(#${g})`} />
      <path d="M8 24 H40 L32 32 H0 Z" fill={`url(#${g})`} />
    </svg>
  );
}
