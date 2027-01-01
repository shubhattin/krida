<div align="center">

<img src="public/img/icon_128_no_pad.png" width="56" height="56" alt="Krida" />

# Krida (क्रीडा)

Play, learn, grow — an open-source hub of interactive Sanskrit word games playable in 16 Indian and ancient scripts, by [The Sanskrit Channel](https://www.youtube.com/@TheSanskritChannel).

<p>
  <a href="https://krida.thesanskritchannel.org/"><img src="docs/assets/btn-play.svg" height="38" alt="Play on the Web" /></a>
</p>

<sub><a href="https://krida.thesanskritchannel.org/">krida.thesanskritchannel.org</a> &nbsp;·&nbsp; 6 Sanskrit games &nbsp;·&nbsp; 16 scripts &nbsp;·&nbsp; Installable PWA</sub>

</div>

## Games

- **Padāvalī (पदावली)** — Sanskrit word search. Drag across adjacent letters (including diagonals) to uncover hidden words, with practice/no-hint modes, hints, timer, and accuracy tracking.
- **Padajāla (पदाजाल)** — Sanskrit crossword. Solve across and down clues with prefilled hint cells, letter input, and completion stats.
- **Dvayī (द्वयी)** — Match-the-following puzzles pairing each Sanskrit prompt with its counterpart.
- **Bhramitā (भ्रमिता)** — Jumbled-word puzzles where you unscramble syllables back into the word.
- **Surūpa (सुरूप)** — Spelling puzzles where you pick the right syllable at each step to restore the word.
- **Anveṣī (अन्वेषी)** — Multiple-choice Sanskrit quizzes with hints and explanations.

## Features

- **16 scripts, instant switching** — Play any puzzle in the script you read best, powered by real-time transliteration:
  - *Modern:* Devanagari (देवनागरी), Telugu (తెలుగు), Kannada (ಕನ್ನಡ), Gujarati (ગુજરાતી), Bengali (বাংলা), Odia (ଓଡ଼ିଆ), Malayalam (മലയാളം), Tamil (தமிழ்), Assamese (অসমীয়া), Gurumukhi (ਗੁਰਮੁਖੀ), Sinhala (සිංහල), Romanized.
  - *Ancient:* Brahmi (𑀩𑁆𑀭𑁍𑀫), Siddham (𑖭𑖿𑖨𑖱𑖾), Grantha (𑌅𑌗𑍍𑌰𑍍), Sharada (𑆳𑆫𑆢𑆳).
- **Daily & scheduled puzzles** — Fresh puzzles go live on a schedule, with reminders.
- **Collections & topics** — Browse puzzles by game, topic, difficulty, or curated multi-game collections.
- **Player dashboard** — Sign in to track starts, completions, best times, accuracy, and recent plays.
- **Installable web app** — Mobile-friendly interface with light/dark themes and home-screen install support.

## Links

- Website & projects: [thesanskritchannel.org](https://thesanskritchannel.org/) · [projects.thesanskritchannel.org](https://projects.thesanskritchannel.org/)
- Social: [YouTube (@TheSanskritChannel)](https://www.youtube.com/@TheSanskritChannel) · [Instagram (@thesanskritchannel)](https://www.instagram.com/thesanskritchannel/)
- Companion tools: [Sanskrit Tools](https://tools.thesanskritchannel.org/) · [Akshara](https://akshara.thesanskritchannel.org/) · [Svara Darshini](https://svara.thesanskritchannel.org/) · [Lipi Lekhika](https://lipilekhika.in)

---

## Technical Overview

- **Framework:** TanStack Start (React 19, SSR, file-based routing)
- **Styling:** Tailwind CSS v4 + shadcn/ui (Base UI primitives)
- **API:** tRPC (type-safe, end-to-end)
- **Database:** PostgreSQL (PlanetScale) with Drizzle ORM
- **Auth:** Better Auth (Google sign-in)
- **Server layer:** [Effect](https://effect.website) for database, AI, and storage services
- **Transliteration:** `lipilekhika`
- **AI:** OpenAI image generation (puzzle & collection artwork) + Vercel AI Gateway for prompt generation
- **Storage & Deployment:** S3 + CloudFront, Vercel (Nitro)

For the full architecture, gameplay mechanics, and content model, see [`TechnicalDetails.md`](./TechnicalDetails.md).

## License

MIT — see [`LICENSE`](./LICENSE).
