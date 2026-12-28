/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        poker: {
          bg: '#0B0D0C',
          card: '#141817',
          green: '#006B45',
          accent: '#008F5B',
          muted: '#929B96',
          text: '#F5F7F5',
          border: '#252C28',
          error: '#B85C5C',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
}