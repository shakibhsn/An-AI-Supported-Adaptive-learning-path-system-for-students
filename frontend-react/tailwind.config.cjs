/**
 * LearnSight theme: the SAME tokens as the Phase 1 frontend (../frontend/tailwind.config.js), so both versions look identical.
 * Palette (owner's reference image): Golden Yellow #FFC100, Amber Orange #FF9A00, Primary Orange #FF7400, Deep Orange #FF4D00, Red #FF0000.
 * Accessibility rule: exact #FF7400 is a FILL carrying dark text (white on it is only 2.7:1); text in brand colour and white-on-orange use the
 * deeper shades 600-900. Tailwind 3.4.17 is pinned to match Phase 1.
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // named motion tokens (arbitrary duration-[..] / ease-[..] are ambiguous once tailwindcss-animate is on, so they would not be generated)
      transitionDuration: { 220: '220ms', 380: '380ms' },
      transitionTimingFunction: { 'out-expo': 'cubic-bezier(0.16, 1, 0.3, 1)', 'in-soft': 'cubic-bezier(0.4, 0, 1, 1)' },
      screens: { xs: '400px' },
      fontFamily: { sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'], mono: ['JetBrains Mono', 'ui-monospace', 'monospace'] },
      boxShadow: { card: '0 1px 2px rgba(24, 24, 27, 0.04)', pop: '0 8px 24px -8px rgba(24, 24, 27, 0.18)' },
      colors: {
        brand: {
          50: '#FFF7ED', 100: '#FFEBD2', 200: '#FFD6A3',
          300: '#FFC100', 400: '#FF9A00', 500: '#FF7400',
          600: '#C44A00', 700: '#A33C00', 800: '#7F2E00', 900: '#5A2000',
        },
        ls: { gold: '#FFC100', amber: '#FF9A00', orange: '#FF7400', deep: '#FF4D00', red: '#FF0000' },
        lavender: '#FFF7ED',
        accent: { DEFAULT: '#FFC100', soft: '#FFF6CC' },
        canvas: '#FAF8F6',
        ink: { DEFAULT: '#252633', soft: '#6F7180' },
        hairline: '#ECE6E0',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],   // shadcn/ui open / close animations (data-[state] classes); disabled under prefers-reduced-motion
};
