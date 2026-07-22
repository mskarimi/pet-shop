import { fontFamily } from "tailwindcss/defaultTheme"
import { Config } from "tailwindcss"

const config: Config = {
  darkMode: "class",
  presets: [require("@medusajs/ui-preset")],
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx}",
    "./src/pages/**/*.{js,ts,jsx,tsx}",
    "./src/components/**/*.{js,ts,jsx,tsx}",
    "./src/modules/**/*.{js,ts,jsx,tsx}",
    "./src/views/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      transitionProperty: {
        width: "width margin",
        height: "height",
        bg: "background-color",
        display: "display opacity",
        visibility: "visibility",
        padding: "padding-top padding-right padding-bottom padding-left",
      },
      colors: {
        brand: {
          sage: "#C4D7CD",
          orange: "#E3622B",
          cream: "#F2DFB6",
          olive: "#6D6E3D",
          mustard: "#A69E3E",
        },
        background: "#FBFAF6",
        foreground: "#243326",
        primary: {
          DEFAULT: "#6D6E3D",
          foreground: "#FFFFFF",
          hover: "#5A5B32",
          active: "#4A4B29",
        },
        secondary: {
          DEFAULT: "#E3622B",
          foreground: "#FFFFFF",
          hover: "#C95020",
        },
        accent: {
          DEFAULT: "#F2DFB6",
          foreground: "#4A4B29",
        },
        card: {
          DEFAULT: "#FFFDF8",
          foreground: "#243326",
        },
        muted: {
          DEFAULT: "#EEF1E6",
          foreground: "#647060",
        },
        border: "#E5E4DB",
        input: "#D9DAD0",
        ring: "#A69E3E",
        success: {
          DEFAULT: "#6D6E3D",
          foreground: "#FFFFFF",
        },
        warning: {
          DEFAULT: "#A69E3E",
          foreground: "#243326",
        },
        destructive: {
          DEFAULT: "#C94F45",
          foreground: "#FFFFFF",
        },
        disabled: {
          DEFAULT: "#E9E9E0",
          foreground: "#8A9283",
        },
        grey: {
          0: "#FFFFFF",
          5: "#F9FAFB",
          10: "#F3F4F6",
          20: "#E5E7EB",
          30: "#D1D5DB",
          40: "#9CA3AF",
          50: "#6B7280",
          60: "#4B5563",
          70: "#374151",
          80: "#1F2937",
          90: "#111827",
        },
      },
      borderRadius: {
        none: "0px",
        soft: "2px",
        base: "4px",
        rounded: "8px",
        large: "16px",
        circle: "9999px",
      },
      maxWidth: {
        "8xl": "100rem",
      },
      screens: {
        "2xsmall": "320px",
        xsmall: "512px",
        small: "1024px",
        medium: "1280px",
        large: "1440px",
        xlarge: "1680px",
        "2xlarge": "1920px",
      },
      fontSize: {
        "3xl": "2rem",
        small: "0.8125rem",
      },
      lineHeight: {
        medium: "1.4rem",
      },
      fontFamily: {
        iranSans: ["IRANSansXFaNum", ...fontFamily.sans],
      },
      keyframes: {
        ring: {
          "0%": { transform: "rotate(0deg)" },
          "100%": { transform: "rotate(360deg)" },
        },
        "fade-in-right": {
          "0%": {
            opacity: "0",
            transform: "translateX(10px)",
          },
          "100%": {
            opacity: "1",
            transform: "translateX(0)",
          },
        },
        "fade-in-top": {
          "0%": {
            opacity: "0",
            transform: "translateY(-10px)",
          },
          "100%": {
            opacity: "1",
            transform: "translateY(0)",
          },
        },
        "fade-out-top": {
          "0%": {
            height: "100%",
          },
          "99%": {
            height: "0",
          },
          "100%": {
            visibility: "hidden",
          },
        },
        "accordion-slide-up": {
          "0%": {
            height: "var(--radix-accordion-content-height)",
            opacity: "1",
          },
          "100%": {
            height: "0",
            opacity: "0",
          },
        },
        "accordion-slide-down": {
          "0%": {
            "min-height": "0",
            "max-height": "0",
            opacity: "0",
          },
          "100%": {
            "min-height": "var(--radix-accordion-content-height)",
            "max-height": "none",
            opacity: "1",
          },
        },
        enter: {
          "0%": { transform: "scale(0.9)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        leave: {
          "0%": { transform: "scale(1)", opacity: "1" },
          "100%": { transform: "scale(0.9)", opacity: "0" },
        },
        "slide-in": {
          "0%": { transform: "translateY(-100%)" },
          "100%": { transform: "translateY(0)" },
        },
        "bottom-sheet-slide-up": {
          "0%": { transform: "translateY(100%)" },
          "100%": { transform: "translateY(0)" },
        },
        "bottom-sheet-slide-down": {
          "0%": { transform: "translateY(0)" },
          "100%": { transform: "translateY(100%)" },
        },
      },
      animation: {
        ring: "ring 2.2s cubic-bezier(0.5, 0, 0.5, 1) infinite",
        "fade-in-right":
          "fade-in-right 0.3s cubic-bezier(0.5, 0, 0.5, 1) forwards",
        "fade-in-top": "fade-in-top 0.2s cubic-bezier(0.5, 0, 0.5, 1) forwards",
        "fade-out-top":
          "fade-out-top 0.2s cubic-bezier(0.5, 0, 0.5, 1) forwards",
        "accordion-open":
          "accordion-slide-down 300ms cubic-bezier(0.87, 0, 0.13, 1) forwards",
        "accordion-close":
          "accordion-slide-up 300ms cubic-bezier(0.87, 0, 0.13, 1) forwards",
        enter: "enter 200ms ease-out",
        "slide-in": "slide-in 1.2s cubic-bezier(.41,.73,.51,1.02)",
        "bottom-sheet-enter":
          "bottom-sheet-slide-up 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards",
        "bottom-sheet-leave":
          "bottom-sheet-slide-down 200ms cubic-bezier(0.4, 0, 1, 1) forwards",
        leave: "leave 150ms ease-in forwards",
      },
    },
  },
  plugins: [require("tailwindcss-radix")(), require("tailwindcss-animate")],
}

export default config
