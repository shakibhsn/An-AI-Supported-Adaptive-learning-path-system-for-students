/**
 * Tailwind configuration for the one-page frontend. This is the SAME theme that used to live in an inline <script> (`tailwind.config = {...}`)
 * in index.html, moved here verbatim so the compiled CSS equals what the CDN runtime generated. Tailwind 3.4.17 is pinned in package.json because
 * that is the version the previous CDN script was built from. `darkMode` is intentionally left at the default ("media"), as it was with the CDN.
 *
 * Design-system colour tokens (UI redesign, Stage 1): every page pulls from the same palette instead of one-off hex / brand-500 strings.
 * Semantic status colours (emerald / amber / red used for mastery badges) deliberately stay Tailwind's built-ins.
 */
// Class names the page ASSEMBLES AT RUNTIME from a variable (the CDN runtime saw them in the live DOM; a build step only sees literal text, so they must be listed).
// Keep this in step with index.html: tests/v2/tailwindOfflineBrowser.minovaTest.ts fails if the page gains another fragment-style class
// (a template such as `bg-${x}-500`), so add the values of the new variable here, or write the full class names out literally.
//   text-${theme.accent}-600 / text-${theme.accent}-700 / border-l-${theme.accent}-500     accent = COURSE_THEME[...].accent
//   bg-${c}-600 / hover:bg-${c}-700                                                          c = the difficulty colour (EASY emerald, MEDIUM amber, HARD red)
const COURSE_ACCENTS = ['brand', 'amber', 'emerald', 'sky', 'rose', 'indigo'];
const DIFFICULTY_COLORS = ['emerald', 'amber', 'red'];
const safelist = [
  ...COURSE_ACCENTS.flatMap((a) => [`text-${a}-600`, `text-${a}-700`, `border-l-${a}-500`]),
  ...DIFFICULTY_COLORS.flatMap((c) => [`bg-${c}-600`, `hover:bg-${c}-700`]),
];

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html'],
  safelist,
  theme: {
    extend: {
      screens: {
        xs: '400px',
      },
      colors: {
        // LearnSight palette (owner's reference image): Golden Yellow #FFC100, Amber Orange #FF9A00, Primary Orange #FF7400,
        // Deep Orange #FF4D00, Red #FF0000. The exact colours are the fills and accents; WCAG AA needs darker shades of the
        // same hue for text and for white-on-orange buttons, so 600-900 are deepened oranges (white on 600 = 4.9:1).
        brand: {
          50: '#FFF7ED',
          100: '#FFEBD2',
          200: '#FFD6A3',
          300: '#FFC100',   // Golden Yellow - subtle highlights
          400: '#FF9A00',   // Amber Orange - secondary actions, hover of primary
          500: '#FF7400',   // Primary Orange - primary buttons and actions (with dark text)
          600: '#C44A00',
          700: '#A33C00',
          800: '#7F2E00',
          900: '#5A2000',
        },
        ls: {
          gold: '#FFC100',
          amber: '#FF9A00',
          orange: '#FF7400',
          deep: '#FF4D00',  // strong accent
          red: '#FF0000',   // critical / destructive
        },
        lavender: '#FFF7ED',
        accent: {
          DEFAULT: '#FFC100',
          soft: '#FFF6CC',
        },
        canvas: '#FAF8F6',
        ink: {
          DEFAULT: '#252633',
          soft: '#6F7180',
        },
        hairline: '#ECE6E0',
      },
    },
  },
};
