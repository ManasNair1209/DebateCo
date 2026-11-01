import forms from '@tailwindcss/forms';
import containerQueries from '@tailwindcss/container-queries';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.js'],
  // Class names assembled at runtime in src/app.js
  safelist: ['md:grid-cols-1', 'md:grid-cols-2'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
        heading: ['"Plus Jakarta Sans"', 'sans-serif'],
        brand: ['"DynaPuff"', 'cursive', 'sans-serif'],
      },
      colors: {
        brand: '#0150d4',
        primary: { DEFAULT: '#0150d4', hover: '#0141b0', light: '#eff6ff', border: '#bfdbfe' },
        agentPro: { DEFAULT: '#0150d4', light: '#eff6ff', border: '#bfdbfe', hover: '#0043b3' },
        agentCon: { DEFAULT: '#059669', light: '#ecfdf5', border: '#a7f3d0', hover: '#047857' },
      },
    },
  },
  plugins: [forms, containerQueries],
};
