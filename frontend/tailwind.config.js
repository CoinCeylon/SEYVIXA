/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: {
          DEFAULT: '#FFFFFF',
          secondary: '#F8F8FC',
          lavender: '#E9E8FF',
          dark: '#111118',
        },
        foreground: {
          DEFAULT: '#111118',
          secondary: '#707074',
          muted: '#9E9EA4',
        },
        border: {
          DEFAULT: '#E8E8EE',
          dark: '#23232F',
        },
        brand: {
          primary: '#7066D8',
          secondary: '#9B8CFF',
          lavender: '#E9E8FF',
          dark: '#111118',
          light: '#F8F8FC',
        },
        status: {
          success: '#27976B',
          warning: '#D99A35',
          danger: '#DC5656',
          info: '#7066D8',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      boxShadow: {
        subtle: '0 1px 3px rgba(17, 17, 24, 0.04), 0 1px 2px rgba(17, 17, 24, 0.02)',
        card: '0 4px 16px -2px rgba(17, 17, 24, 0.05), 0 2px 6px -1px rgba(17, 17, 24, 0.03)',
        dark: '0 20px 40px -15px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08)',
        glow: '0 0 30px -5px rgba(112, 102, 216, 0.25)',
      },
      animation: {
        'pulse-subtle': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      }
    },
  },
  plugins: [],
}
