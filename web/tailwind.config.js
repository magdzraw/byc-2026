/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#0A0D0E',
          900: '#101416',
          850: '#14181A',
          800: '#1B2023',
        },
        ember: {
          500: '#F97316',
          600: '#EA580C',
        },
        forest: {
          600: '#1E6B47',
          700: '#165337',
          800: '#0E3D28',
        },
      },
    },
  },
  plugins: [],
};
