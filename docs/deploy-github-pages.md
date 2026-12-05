# Deploying Caprice Studio to GitHub Pages (13" iPad Stand Setup)

Caprice Studio is a 100% static client-side PWA (`vite.config.ts` uses `base: './'`). It deploys cleanly to GitHub Pages with zero backend servers, zero environment secrets, and strict RAM-only Google Gemini API key handling.

---

## 1. Create & Push Your GitHub Repository

1. Create a new repository on GitHub (e.g. `caprice-studio`).
2. From `/home/antigravity/generative-etudes`, push `main`:
   ```bash
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
3. In your GitHub repository, open **Settings → Pages → Build and deployment**:
   - Set **Source** to **GitHub Actions**.
4. The workflow at [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml) runs automatically on every push to `main`:
   - Installs dependencies (`npm ci`), runs `npm test`, builds `dist/` (`npm run build`), and publishes to:
     `https://<your-username>.github.io/<your-repo>/`

---

## 2. Get a Free Google AI Studio Key in 30 Seconds & Save to Face ID / 1Password

Caprice Studio's algorithmic Kreutzer & Enrico Polo engine runs **100% offline** with no API key. To unlock **Voice Steer** (native microphone audio understanding for violin terms), **Holistic Coach Notes**, and **Full AI Etude Composition**:

1. Visit **[Google AI Studio API Keys](https://aistudio.google.com/app/apikey)** and sign in with a Google account.
2. Click **Create API key** (the free tier is generous for personal practice sessions) and copy the `AIza...` key.
3. Open your deployed Caprice Studio URL in Safari on your iPad or Mac, tap **Speak** (or **Journal & AI → Gemini Auth**), paste your key once, and tap **Connect Gemini** (or **Save Settings**).
4. When Safari / iCloud Keychain (**Apple Passwords**) or **1Password** asks to save the credential (`caprice-studio-gemini`), tap **Save Password**.
5. On every future practice session, simply tap the API key field and authenticate with **1-tap Face ID / Touch ID** to autofill it into session RAM.

---

## 3. Add to Your 13" iPad Home Screen (Full-Screen Music Stand Mode)

1. Open `https://<your-username>.github.io/<your-repo>/` in **Safari** on your 13" iPad.
2. Tap the **Share** button (square with upward arrow) in the Safari toolbar.
3. Tap **Add to Home Screen**, confirm the name **Caprice Studio**, and tap **Add**.
4. Launch **Caprice Studio** from your Home Screen — it opens full-screen (`apple-mobile-web-app-capable`), adapts automatically to 13" iPad Portrait and Landscape without scrolling, and supports one-tap **Stand Mode** for distraction-free sight-reading.

---

## 4. Security & Practice Notes Architecture

- **Strict RAM-Only Key Storage (`src/engine/storage.ts`)**:
  - `saveLlmConfig()` always strips `apiKey` before saving non-secret Gemini preferences (`model`, `generationMode`, `audioInputMode`, `autoComposeOnNext`) to `localStorage`.
  - `loadLlmConfig()` always returns `apiKey: ''` and actively purges any legacy `apiKey` or 3rd-party provider fields if found.
  - Your key stays solely in React/JS memory for the active tab/app session and evaporates immediately when you close the app or tab.
- **Password Manager / Face ID Autofill Forms (`AiComposerDrawer.tsx` & `VoiceSteerOverlay.tsx`)**:
  - `<form autoComplete="on">` with an `sr-only` `username` (`caprice-studio-gemini`) and `password` (`autoComplete="current-password"`) lets Apple Passwords or 1Password securely store and autofill the key on demand.
- **Header-Only Gemini Authentication (`src/engine/llmClient.ts`)**:
  - Both live model discovery (`GET /v1beta/models`) and generation (`POST .../models/{model}:generateContent`) send the key strictly in the `x-goog-api-key` HTTP header — never in `?key=` URL query strings.
- **Tight Content-Security-Policy (`index.html`)**:
  - Locks `default-src` to `'self'`, disables `object-src 'none'`, restricts `base-uri 'self'`, and locks `connect-src` exclusively to `'self' https://generativelanguage.googleapis.com`.
- **Human-Debuggable Practice Notes (`src/engine/journal.ts`)**:
  - Stores two compact, holistically rewritten Markdown sections (`Today's Session Focus (Short-Term)` and `Long-Term Playing Style`) in `localStorage` (`caprice_studio_journal_md_v1`), directly readable/editable inside **Journal & AI → Coach Notes**, exportable/importable as `caprice-practice-notes.md`, and injected verbatim into Gemini prompts.
