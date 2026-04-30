/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: {
          bg: 'rgb(var(--canvas-bg) / <alpha-value>)',
          panel: 'rgb(var(--canvas-panel) / <alpha-value>)',
          border: 'rgb(var(--canvas-border) / <alpha-value>)',
          accent: 'rgb(var(--canvas-accent) / <alpha-value>)'
        }
      }
    }
  },
  plugins: []
}
