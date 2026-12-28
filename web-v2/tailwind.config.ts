import type { Config } from "tailwindcss";

/**
 * Design system reference notes:
 * - Sophisticated dark-first scheme (Aave-style polish, not cyberpunk).
 * - Numerical data deserves its own monospace stack.
 * - Senior tranche = mint (stability), junior = amber (yield), neutral = ink/cream.
 * - Subtle borders > heavy shadows.
 * - Motion stays under 240ms (Aave-style restraint).
 */

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx,js,jsx,mdx}",
    "./components/**/*.{ts,tsx,js,jsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        // Neutral ink + cream system. Inspired by Nest/Aave restraint.
        ink: {
          50:  "#F8F9FB",
          100: "#EEF1F5",
          200: "#D7DCE3",
          300: "#B6BDC7",
          400: "#888F9C",
          500: "#5D6470",
          600: "#3F4651",
          700: "#272D38",
          800: "#161B24",   // primary dark surface
          900: "#0B0F16",   // primary dark background
          950: "#06080D",
        },
        // Tranche semantics
        senior: {
          50:  "#ECFBF6",
          100: "#D2F4E7",
          400: "#5BE0B6",
          500: "#2BC79A",   // ETHR / sETHR primary
          600: "#1FA582",
          700: "#177D63",
        },
        junior: {
          50:  "#FFF8EC",
          100: "#FCEAC3",
          400: "#F6BB54",
          500: "#E89C2A",   // ETHX primary
          600: "#C57E1B",
          700: "#956013",
        },
        // Subtle accent for governance / docs links
        accent: {
          400: "#8AB4FF",
          500: "#5C8DF6",
          600: "#3F6FD5",
        },
        // Semantic
        danger: {
          400: "#F87E7E",
          500: "#E55353",
          600: "#B13F3F",
        },
        warning: {
          400: "#FFD66B",
          500: "#F4B530",
        },
      },
      fontSize: {
        // Tight type scale for dashboard density
        "metric-xl": ["48px", { lineHeight: "52px", letterSpacing: "-0.02em", fontWeight: "500" }],
        "metric-lg": ["32px", { lineHeight: "36px", letterSpacing: "-0.015em", fontWeight: "500" }],
        "metric":    ["20px", { lineHeight: "26px", letterSpacing: "-0.005em", fontWeight: "500" }],
        "label":     ["11px", { lineHeight: "16px", letterSpacing: "0.06em",  fontWeight: "500" }],
        "hero":      ["clamp(40px, 6.5vw, 84px)", { lineHeight: "1.04", letterSpacing: "-0.035em", fontWeight: "500" }],
      },
      borderRadius: {
        xs: "4px",
        sm: "6px",
        DEFAULT: "10px",
        lg: "14px",
        xl: "20px",
        "2xl": "28px",
      },
      spacing: {
        // Generous, used for section padding
        "section-y": "112px",
        "card-x": "28px",
        "card-y": "24px",
      },
      transitionTimingFunction: {
        smooth: "cubic-bezier(0.22, 0.61, 0.36, 1)",
      },
      transitionDuration: {
        DEFAULT: "180ms",
        slow: "320ms",
      },
      boxShadow: {
        card:        "0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 24px -16px rgba(0,0,0,0.5)",
        "card-hover":"0 1px 0 0 rgba(255,255,255,0.06) inset, 0 12px 32px -16px rgba(0,0,0,0.6)",
        focus:       "0 0 0 3px rgba(92,141,246,0.35)",
      },
      backgroundImage: {
        // Subtle gradient backdrop for hero (Solana-restrained)
        "hero-glow":
          "radial-gradient(80% 60% at 50% 0%, rgba(92,141,246,0.18) 0%, rgba(43,199,154,0.08) 35%, transparent 70%)",
        "card-sheen":
          "linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0) 100%)",
      },
    },
  },
  plugins: [],
};

export default config;
