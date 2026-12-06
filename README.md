# Caprice Studio

An iPad and desktop music-stand companion for violinists—combining **1,189 sight-readable public-domain classic etude excerpts** with an **on-demand AI etude composer** and responsive Urtext notation.

**Live App:** [lemonzi.github.io/caprice-studio](https://lemonzi.github.io/caprice-studio/)

---

## Features

- **Classics Mode (10 Books · 1,189 Excerpts):**
  - Sight-readable public-domain violin etude books split into stand-legible 11–16 bar pages and lazy-loaded at runtime from `public/repertoire/books/*.json`:
    - **Rodolphe Kreutzer** — *42 Études ou Caprices* (213 excerpts)
    - **Enrico Polo** — *30 Studi a corde doppie* (1922, 98 excerpts)
    - **Jakob Dont** — *24 Preparatory Exercises to Kreutzer & Rode, Op. 37* (94 excerpts)
    - **Hans Sitt** — *100 Etudes, Op. 32*, Books 1–3 (219 excerpts)
    - **Franz Wohlfahrt** — *60 Studies, Op. 45* (169 excerpts)
    - **Heinrich Ernst Kayser** — *36 Studies, Op. 20* (120 excerpts)
    - **Jacques Féréol Mazas** — *Op. 36*, Books 1 & 2 (*Spéciales* & *Brillantes*, 205 excerpts)
    - **Henry Schradieck** — *School of Violin Technics, Book 1* (60 excerpts)
    - Plus curated **J.S. Bach** & **Niccolò Paganini** excerpts
  - Per-composer author toggles, **Favorites Only (`★`)** mode, bowing variants (`Détaché`, `2+2`, `3+1`, `1+3`, `4-Note Legato`, `Martelé`), and natural downbeat arrival endings.
- **Studio Mode (AI Etude Composer & Coach):**
  - Composes custom violin etudes on demand with voice/text steering, violin playability validation, and portable Markdown Practice Notes (`.md` export/import).
  - Supports two AI backends:
    - **Gemini API Key (BYOK):** Standalone browser mode (no backend or `.env` required; API key stays in memory only and is never written to `localStorage` or cookies).
    - **AGY Harness Mode (No API Key):** Local dev/preview Vite bridge (`/__agy/*`) with dual eager prefetching (`Next Classic` & `Next Studio`), documented in [skills/caprice-studio/SKILL.md](skills/caprice-studio/SKILL.md).
- **Urtext Stand Engraving:**
  - Zero-scroll responsive **VexFlow 4.2.5** SVG layout (`>= 32px` staff height on 13" iPad Portrait & Landscape with rotation reflow).
  - Minimal shift- and extension-focused fingerings, large stand-distance dynamics, and Sheet / Stage (Dark) / Crisp themes.

---

## Development

No environment variables are required to run locally.

```bash
npm ci
npm run dev
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local Vite dev server (with AGY Harness bridge) |
| `npm run build` | Typecheck and build the production static bundle (`dist/`) |
| `npm run preview` | Preview the production bundle locally |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm test` | Run the Vitest unit & engraving test suite |
| `npm run repertoire:build` | Validate `public/repertoire/books/*.json` and rebuild `public/repertoire/catalog.json` |

---

## Repertoire & Attribution

All musical works included in `public/repertoire/books/` are public-domain compositions. Symbolic encodings and transcriptions are attributed inside each book's `sourceAttribution` and `publicDomainNote` fields:

- **J.S. Bach** (*Sei Solo*, BWV 1001–1006): Bach Violin Dataset MusicXML (Public Domain).
- **Niccolò Paganini** (*24 Caprices, Op. 1*): Mutopia Project LilyPond (Public Domain).
- **Hans Sitt** (*Op. 32*): Book 1 adapted from Mutopia #929 (Erasmo Fernandes, CC BY-SA 2.5) / Fuzzy Logic; Books 2–3 from [Fuzzy Logic Presto](https://presto.fuzzylogic.co.za/etudes/) (CC0 Public Domain).
- **Franz Wohlfahrt** (*Op. 45*) & **Heinrich Ernst Kayser** (*Op. 20*): MusicXML by Philipp Büttgenbach, adapted by Fuzzy Logic (CC BY-SA 4.0).
- **J.F. Mazas** (*Op. 36*) & **Henry Schradieck** (*Book 1*): [Fuzzy Logic Presto](https://presto.fuzzylogic.co.za/etudes/) (CC0 Public Domain).
- **Rodolphe Kreutzer** (*42 Études*, G. Schirmer 1894), **Enrico Polo** (*30 Studi a corde doppie*, Ricordi 1922), and **Jakob Dont** (*Op. 37*, G. Schirmer 1902): Transcribed from public-domain editions.
