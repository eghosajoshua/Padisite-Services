/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "rgb(var(--c-paper) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        ink: "rgb(var(--c-ink) / <alpha-value>)",
        mute: "rgb(var(--c-mute) / <alpha-value>)",
        line: "rgb(var(--c-line) / <alpha-value>)",
        brand: {
          DEFAULT: "rgb(var(--c-brand) / <alpha-value>)",
          dark: "rgb(var(--c-brand-dark) / <alpha-value>)",
          soft: "rgb(var(--c-brand-soft) / <alpha-value>)",
        },
        signal: "rgb(var(--c-accent) / <alpha-value>)",
      },
      fontFamily: {
        display: ["Manrope", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["Manrope", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      // Soft, generous curves (dashboard-style cards, pill controls)
      borderRadius: {
        md: "10px",
        lg: "14px",
        xl: "18px",
        "2xl": "24px",
        "3xl": "32px",
        card: "28px",
      },
      boxShadow: {
        sm: "0 1px 2px rgb(18 32 31 / 0.05)",
        DEFAULT: "0 2px 8px rgb(18 32 31 / 0.09)",
        md: "0 8px 24px -10px rgb(18 32 31 / 0.18)",
        lg: "0 18px 44px -16px rgb(18 32 31 / 0.26)",
        xl: "0 30px 70px -22px rgb(18 32 31 / 0.34)",
        card: "0 1px 2px rgb(18 32 31 / 0.06), 0 10px 30px -12px rgb(18 32 31 / 0.18)",
        brand: "0 2px 6px -2px rgb(14 107 99 / 0.28)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "none" },
        },
        "pop-in": {
          "0%": { opacity: "0", transform: "scale(.97) translateY(8px)" },
          "100%": { opacity: "1", transform: "none" },
        },
        "fade-in": { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        "slide-in": {
          "0%": { opacity: "0", transform: "translateX(16px)" },
          "100%": { opacity: "1", transform: "none" },
        },
        "slide-in-left": {
          "0%": { opacity: "0", transform: "translateX(-24px)" },
          "100%": { opacity: "1", transform: "none" },
        },
        "slide-down": {
          "0%": { opacity: "0", transform: "translateY(-6px)" },
          "100%": { opacity: "1", transform: "none" },
        },
        "load-bar": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(260%)" },
        },
        grow: {
          "0%": { transform: "scaleY(0)" },
          "100%": { transform: "scaleY(1)" },
        },
        float: {
          "0%,100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
        "ping-soft": {
          "0%": { transform: "scale(1)", opacity: ".5" },
          "100%": { transform: "scale(2)", opacity: "0" },
        },
      },
      animation: {
        "fade-up": "fade-up .5s cubic-bezier(.2,.7,.2,1) both",
        "pop-in": "pop-in .22s cubic-bezier(.2,.8,.2,1) both",
        "fade-in": "fade-in .2s ease-out both",
        "slide-in": "slide-in .3s cubic-bezier(.2,.8,.2,1) both",
        "slide-in-left": "slide-in-left .3s cubic-bezier(.2,.8,.2,1) both",
        "slide-down": "slide-down .2s ease-out both",
        "load-bar": "load-bar 1.3s cubic-bezier(.4,0,.2,1) infinite",
        grow: "grow .9s cubic-bezier(.2,.8,.2,1) both",
        float: "float 6s ease-in-out infinite",
        "float-slow": "float 9s ease-in-out infinite",
        "ping-soft": "ping-soft 2.2s cubic-bezier(0,0,.2,1) infinite",
      },
    },
  },
  plugins: [],
};
