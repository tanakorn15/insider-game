import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      screens: {
        desk: "900px",
      },
      colors: {
        felt: {
          spot: "#2A2321",
          mid: "#1F1B1A",
          edge: "#161312",
        },
        noir: {
          DEFAULT: "#1C1917",
          surface: "#262120",
          line: "rgba(245, 240, 230, 0.18)",
        },
        ivory: {
          DEFAULT: "#F5F0E6",
          light: "#FFFFFF",
          mid: "#EFE9DD",
          edge: "#D8CFC0",
        },
        ink: {
          DEFAULT: "#1C1917",
          soft: "#6B6056",
        },
        crimson: {
          DEFAULT: "#D93829",
          bright: "#E04A3B",
          dark: "#A9271B",
        },
        brass: {
          DEFAULT: "#C9BFB0",
          light: "#F5F0E6",
        },
        emeraldInk: "#D93829",
      },
      fontFamily: {
        heading: ["var(--font-heading)", "var(--font-sans)", "Prompt", "sans-serif"],
        body: ["var(--font-body)", "var(--font-sans)", "Sarabun", "sans-serif"],
        mono: ["var(--font-space-mono)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
