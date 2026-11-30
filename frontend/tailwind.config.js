/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#050811',
          900: '#080D1A',
          850: '#0D1426',
          800: '#111A30',
          750: '#16213D',
        },
      },
      boxShadow: {
        glowCyan: '0 0 24px -6px rgba(6, 182, 212, 0.35)',
        glowPurple: '0 0 24px -6px rgba(139, 92, 246, 0.35)',
      },
    },
  },
  plugins: [],
};
