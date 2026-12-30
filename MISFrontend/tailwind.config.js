// Light blue, the app's one accent. The other blues and violets are the same
// scale, so every hand-styled page and popup follows the theme (src/theme.js).
const brand = {
  50: "#f3f9fe",
  100: "#eaf4fc",
  200: "#cfe5f6",
  300: "#b0d5f0",
  400: "#8cc0e8",
  500: "#4f9ad3",
  600: "#2b78b8",
  700: "#256ba6",
  800: "#1f5f96",
  900: "#1a4a75",
};

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        blue: brand,
        sky: brand,
        indigo: brand,
        violet: brand,
        primary: "#2b78b8",
        secondary: "#5b6b7b",
        accent: "#8cc0e8",
        background: "#f5f7fa",
        text: "#1a2332",
        surface: "#eaf4fc",
        border: "#e1e7ee",
      },
      fontFamily: {
        sans: ["Inter", "Roboto", "sans-serif"],
      },
      // Same corners as the MUI fields and buttons (src/theme.js).
      borderRadius: {
        DEFAULT: "8px",
        md: "8px",
        lg: "9px",
      },
      boxShadow: {
        card: "0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)",
      },
    },
  },
  plugins: [],
};

