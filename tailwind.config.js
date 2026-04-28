/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: {
          bg: '#f7f7f8',
          panel: '#ffffff',
          border: '#e4e4e7',
          accent: '#7c6fff'
        }
      }
    }
  },
  plugins: []
}
