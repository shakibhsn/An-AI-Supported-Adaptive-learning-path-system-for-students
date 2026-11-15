# Frontend

One static page: `index.html`. No framework, no bundler. Serve it with any static server (`npx serve -l 3000 .`) or let the API serve it (`SERVE_FRONTEND=true`).

## Tailwind CSS (compiled locally, embedded in the page)

The page used to load Tailwind from a CDN at runtime (an unversioned Google-hosted development build). It no longer does. Tailwind **3.4.17** (the version that CDN script was built from) is compiled ahead of time and the CSS is embedded **inside `index.html`**, in a `<style id="tailwind-build">` block at the end of `<head>`.

| File | Purpose |
|---|---|
| `tailwind.config.js` | The theme (brand colours, the custom `xs` 400px screen). Moved verbatim from the old inline `tailwind.config = {...}` script. |
| `src/tailwind.input.css` | The three `@tailwind` directives |
| `scripts/build-css.cjs` | Compiles the CSS and embeds it between two marker comments |
| `package.json` | Pins `tailwindcss` to the exact version `3.4.17` (a dev dependency; nothing is needed at runtime) |

### Daily use
```bash
cd frontend
npm ci                   # once: installs exactly the versions in package-lock.json (Tailwind 3.4.17)
npm run build:css        # after adding or changing Tailwind classes in index.html
npm run watch:css        # or: rebuild automatically while you edit
npm run check:css        # exits 1 if the embedded CSS is out of date
```

**Rule of thumb:** with the CDN a new class "just worked". Now a class that is not in the embedded CSS has no effect until you run `npm run build:css`. The test suite fails (`STATIC: the embedded CSS is up to date`) if you forget.

### Why embedded in `index.html` and not a separate `tailwind.css`
- The API's single-origin mode (`SERVE_FRONTEND=true`, used behind one tunnel) serves **only** `index.html`; a second file would return 404.
- The browser test suites hand `index.html` to every path of their fake origin, so a second file would be received as HTML.
- One file keeps every way of serving the page working with no backend change.

### Things to know
- **Class names must appear as whole strings in `index.html`.** Tailwind finds classes by scanning the text. `'bg-' + color` or `` `text-${size}-600` `` will NOT be found, because only the finished class exists at runtime, and the old CDN used to catch it in the live page while a build step cannot. Write the full class (`bg-red-100`), or add the values to the `safelist` in `tailwind.config.js`.
- **The page does build four such classes at runtime**, and they are listed in the `safelist`: `text-${theme.accent}-600`, `text-${theme.accent}-700` and `border-l-${theme.accent}-500` (accent is one of `brand`, `amber`, `emerald`, `sky`, `rose`, `indigo`, from `COURSE_THEME`), and `bg-${c}-600 hover:bg-${c}-700` (`c` is `emerald`, `amber` or `red`, the difficulty colours). Without the safelist the course header card loses its coloured left border and the difficulty buttons lose their colour.
- **A test guards this.** `backend/tests/v2/tailwindOfflineBrowser.minovaTest.ts` fails if the page gains another runtime-built class fragment, or if a course accent or difficulty colour exists that is not safelisted. The fix is then either to write the class out in full or to extend `COURSE_ACCENTS` / `DIFFICULTY_COLORS` in `tailwind.config.js`. (Comment lines are ignored by the guard.)
- **The CSS is deliberately not minified.** The minifier rewrites declarations (for example it merges `border-width/style/color` into a `border` shorthand), and the goal was styling identical to the CDN's. Size is about 58 KB.
- **Cascade order is unchanged:** the block sits after the page's own `<style>`, exactly where the CDN runtime appended its sheet, so a utility still beats a custom class (such as `.btn-primary`) on the same element.
- **Dark mode** is the Tailwind default (`media`), as before. The page uses no `dark:` classes.
- The build scans the page *without* its own embedded block, so rebuilding twice gives byte-identical output.

### Still loaded from the internet at runtime (not Tailwind)
| What | Where | If blocked |
|---|---|---|
| Inter and JetBrains Mono fonts | Google Fonts (`<link>` in `<head>`) | Falls back to the system font stack already in the CSS (`-apple-system, Segoe UI, Roboto, sans-serif`) |
| YouTube player | YouTube IFrame API, loaded when a video opens | The page shows its existing "Open on YouTube" fallback |
| Book covers | `covers.openlibrary.org` | The cover is not shown |

Self-hosting the two fonts would remove the first dependency; that is a separate, small change.

### Reproducibility (verified 2026-11-10)
- Running `npm run build:css` again on an up-to-date page changes nothing (three rebuilds gave a byte-identical file).
- A clean-room build gives the same bytes: copy `index.html`, `package.json`, `package-lock.json`, `tailwind.config.js`, `scripts/` and `src/` into an empty folder, delete the `<style id="tailwind-build">` block from the copy, run `npm ci` and then `npm run build:css`. The result was byte-identical to the checked-in `index.html` (SHA-256 `753bbc89…b85e` at that time; the hash changes whenever the page changes, so compare against your own build, not this value).
- `npm run check:css` and the offline suite (`npm run test:tailwind` in `backend/`) fail if the embedded CSS is out of date.

### Verification tools (one-off)
`backend/scripts/tailwindParityCheck.cjs` compares the embedded CSS with what the old CDN runtime generates (needs a saved copy of the old CDN script and the old `index.html`, served from local files). `backend/tests/v2/tailwindOfflineBrowser.minovaTest.ts` runs the page with every external request blocked, and with `TW_BEFORE_HTML` and `TW_CDN_JS` set it also compares screenshots with the old page pixel for pixel.

### Planned React / Vite / Tailwind migration
This step does not conflict with it. A Vite build with Tailwind replaces `scripts/build-css.cjs` and the embedded block; `tailwind.config.js` carries over as the theme.
