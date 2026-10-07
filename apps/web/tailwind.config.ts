import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: "#0f4c81",
        ink: "#14213d",
        sand: "#f3efe6",
        clay: "#e8742c",
        gold: "#ffd166",
        good: "#1e8449",
        bad: "#c0392b",
        line: "#d5deea",
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "var(--font-ar)", "ui-sans-serif", "sans-serif"],
      },
      boxShadow: {
        phone: "0 24px 60px rgba(20, 33, 61, 0.18)",
      },
    },
  },
  plugins: [],
};

export default config;
