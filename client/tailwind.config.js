/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        surface: {
          950: '#07080d',
          900: '#0d1017',
          850: '#131722',
          800: '#191f2e',
          700: '#242c40',
        },
      },
      animation: {
        'pulse-glow': 'pulseGlow 1.8s ease-in-out 2',
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(99, 102, 241, 0)' },
          '50%': { boxShadow: '0 0 0 6px rgba(99, 102, 241, 0.55)' },
        },
      },
    },
  },
  plugins: [],
};
