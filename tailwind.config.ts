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
          spot: "#1A090D",
          mid: "#0D0D11",
          edge: "#070709",
        },
        noir: {
          DEFAULT: "#0A0A0C",
          surface: "#131317",
          line: "rgba(242, 237, 227, 0.16)",
        },
        ivory: {
          DEFAULT: "#F2EDE3",
          light: "#FAF7F2",
          mid: "#E7E0D2",
          edge: "#C9C0B0",
        },
        ink: {
          DEFAULT: "#0A0A0C",
          soft: "#55504A",
        },
        crimson: {
          DEFAULT: "#E31B2D",
          bright: "#FF293D",
          dark: "#7A0B15",
        },
        brass: {
          DEFAULT: "#B8B0A4",
          light: "#F2EDE3",
        },
        emeraldInk: "#E31B2D",
      },
      fontFamily: {
        heading: ["var(--font-heading)", "var(--font-sans)", "Prompt", "sans-serif"],
        body: ["var(--font-body)", "var(--font-sans)", "Sarabun", "sans-serif"],
        mono: ["var(--font-space-mono)", "var(--font-jetbrains)", "ui-monospace", "monospace"],
        display: ["var(--font-display)", "var(--font-heading)", "Cinzel", "serif"],
      },
    },
  },
  plugins: [],
};

export default config;
