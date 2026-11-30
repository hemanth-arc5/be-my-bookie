/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: { extend: {
    colors: { ink: '#101116', paper: '#f5f1eb', muted: '#a5a3ad', amber: '#e9ad70', lavender: '#b4a1d6', cyan: '#8ac5c4' },
    fontFamily: { sans: ['DM Sans', 'sans-serif'], display: ['Space Grotesk', 'sans-serif'] }
  }},
  plugins: []
}