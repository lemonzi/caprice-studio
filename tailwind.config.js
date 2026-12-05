/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Cormorant Garamond"', '"Libre Baskerville"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        parchment: {
          50: '#FDFBF7',
          100: '#F7F3EA',
          200: '#EFE8D8',
          300: '#E2D6BE',
        },
        ink: {
          900: '#1C1917',
          700: '#44403C',
          500: '#78716C',
        },
        spruce: {
          600: '#8C3B2B',
          700: '#702D20',
        },
      },
    },
  },
  plugins: [],
};
