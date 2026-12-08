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
          spot: "#3B151B",
          mid: "#220B0F",
          edge: "#110507",
        },
        ivory: {
          DEFAULT: "#F4EFE6",
          light: "#FAF6EE",
          mid: "#EAE1D1",
          edge: "#C9BFA9",
        },
        ink: {
          DEFAULT: "#1C1917",
          soft: "#57534E",
        },
        crimson: {
          DEFAULT: "#D92B3A",
          dark: "#8E1924",
        },
        brass: {
          DEFAULT: "#D9A441",
          light: "#F2CB78",
        },
        emeraldInk: "#227A5B",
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
