/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./App.{js,jsx,ts,tsx}",
    "./app/**/*.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}"
  ],
  presets: [require("nativewind/preset")],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: 'rgb(var(--color-primary) / <alpha-value>)',
          foreground: 'rgb(var(--color-primary-foreground) / <alpha-value>)',
          100: '#e7f3fd',
          200: '#c6e2fa',
          300: '#97caf7',
          400: '#5fadf2',
          500: '#1d8ced',
          600: '#1074cb',
          700: '#0d5ea5',
          800: '#0b4b84',
          900: '#08365e',
        },
        secondary: {
          DEFAULT: 'rgb(var(--color-secondary) / <alpha-value>)',
          foreground: 'rgb(var(--color-on-surface) / <alpha-value>)',
        },
        background: 'rgb(var(--color-background) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        surfaceVariant: 'rgb(var(--color-surface-variant) / <alpha-value>)',
        card: 'rgb(var(--color-surface) / <alpha-value>)',
        error: 'rgb(var(--color-error) / <alpha-value>)',
        success: 'rgb(var(--color-success) / <alpha-value>)',
        warning: 'rgb(var(--color-warning) / <alpha-value>)',
        info: 'rgb(var(--color-info) / <alpha-value>)',
        onBackground: 'rgb(var(--color-on-background) / <alpha-value>)',
        onSurface: 'rgb(var(--color-on-surface) / <alpha-value>)',
        onSurfaceVariant: 'rgb(var(--color-on-surface-variant) / <alpha-value>)',
        outline: 'rgb(var(--color-outline) / <alpha-value>)',
        income: 'rgb(var(--color-income) / <alpha-value>)',
        expense: 'rgb(var(--color-expense) / <alpha-value>)',
        assets: 'rgb(var(--color-assets) / <alpha-value>)',
        liabilities: 'rgb(var(--color-liabilities) / <alpha-value>)',
        equity: 'rgb(var(--color-equity) / <alpha-value>)',
        investments: 'rgb(var(--color-investments) / <alpha-value>)',
        savings: 'rgb(var(--color-savings) / <alpha-value>)',
      },
      borderRadius: {
        '3xl': '1.375rem', // 22px — the panel radius in the token file
        '4xl': '1.75rem',  // 28px — sheets and feature cards
      },
    },
  },
  plugins: [],
}
