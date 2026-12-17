/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#F8F9FA",
        surface: "#FFFFFF",
        ink: "#111827",
        muted: "#4B5563",
        line: "#E2E8F0",
        brand: {
          DEFAULT: "#0F766E",
          hover: "#115E59",
          soft: "#E7F3F1",
          faint: "#F0F8F7",
        },
        warm: {
          DEFAULT: "#D97706",
          deep: "#B45309",
          soft: "#FFF7E8",
        },
        risk: {
          low: "#15803D",
          medium: "#B45309",
          high: "#B91C1C",
          lowSoft: "#EFF8F1",
          mediumSoft: "#FFF7E8",
          highSoft: "#FDEEEE",
        },
        chart: {
          teal: "#0F766E",
          amber: "#D97706",
          slate: "#475569",
          emerald: "#059669",
          crimson: "#DC2626",
        },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', "Segoe UI", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(17, 24, 39, 0.035), 0 2px 6px rgba(17, 24, 39, 0.025)",
        float: "0 16px 40px rgba(17, 24, 39, 0.10)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(7px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "dash-flow": {
          "0%": { strokeDashoffset: "48" },
          "100%": { strokeDashoffset: "0" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "0.45" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.36s ease-out both",
        "dash-flow": "dash-flow 2.2s linear infinite",
        "pulse-soft": "pulse-soft 2.8s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
