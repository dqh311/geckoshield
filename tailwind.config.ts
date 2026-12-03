import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        editorial: {
          paper: "#F7F7F4",
          surface: "#FFFFFF",
          stone: "#EFEFEA",
          ink: "#0F1412",
          secondary: "#525B57",
          muted: "#6B7570",
          hairline: "#DFDFD8",
          forest: "#15803D",
          "forest-hover": "#166534",
          safe: "#15803D",
          caution: "#B45309",
          danger: "#B91C1C",
        },
      },
    },
  },
  plugins: [],
};

export default config;
