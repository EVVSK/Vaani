# Vaani (वाणी): the voice-first BRD agent

**Describe what you need, out loud, in your own language. Vaani turns the conversation into a verified Business Requirements Document (BRD) and a first working version of the app.**

Built on [Sarvam AI](https://www.sarvam.ai/) speech, voice and translation APIs, with an LLM (Gemini by default) for reasoning.

---

## Contents

1. [What it is](#what-it-is)
2. [What it does](#what-it-does)
3. [How it works](#how-it-works)
4. [Getting started](#getting-started)
5. [Configuration](#configuration)
6. [Using the app](#using-the-app)
7. [Project structure](#project-structure)
8. [Testing](#testing)
9. [Limitations](#limitations)
10. [More documentation](#more-documentation)

---

## What it is

Small business owners in India often describe what they need in Hindi, Tamil, Kannada or another Indian language. The vendor who builds the software needs a precise English requirements document. A lot gets lost in between: deadlines and budgets are never stated, numbers change in translation, and two stakeholders contradict each other without anyone noticing.

Vaani sits in that gap. The owner speaks. Vaani transcribes, asks about anything that is missing, flags vague or conflicting statements, and writes the BRD. Every requirement in the BRD points back to the exact words someone said, and you can play back the original voice clip.

**Supported languages:** Hindi, Marathi, Tamil, Telugu, Bengali, Kannada and English.

## What it does

- **Records requirements by voice.** Live microphone capture with speaker labels, an uploaded meeting recording (speakers are separated automatically), or a photo or PDF of handwritten notes.
- **Asks follow-up questions.** Checks the conversation against eight things every BRD needs (goal, users, features, timeline, budget, success measure, constraints, sign-off owner). It asks only about the missing ones, in your language and out loud.
- **Extracts and verifies requirements.** Each requirement must quote the transcript word for word. Numbers must have been spoken. Vague words ("jaldi", "simple") get a clarifying question, and contradictions between speakers are flagged.
- **Lets owners approve by voice.** Hear the original clip, hear the requirement read back in your language, then say "haan" or "nahi".
- **Writes the BRD.** Twelve standard sections, traceability, acceptance criteria, open questions, a verification report and sign-off. Download as PDF, Word, JSON or YAML, in English or any supported language.
- **Generates a starter app.** A single-page web app built from the approved BRD, shareable by link, QR code or WhatsApp.
- **Includes in-app help.** A **? Help** button on every step explains what to do next, in the selected language.

## How it works

```
 Browser (React + Vite)
   Start ─▶ Speak ─▶ Agent questions ─▶ Review ─▶ Approve ─▶ BRD + App
        │
        │  HTTP (JSON / audio uploads)
        ▼
 FastAPI backend (Python)
   speech-to-text ─ gap check ─ extraction ─ verifier ─ conflict check ─ BRD drafting ─ app generation
        │
        ├── Sarvam AI: Saaras (speech-to-text), Bulbul (text-to-speech), Translate, Doc AI
        └── Main LLM: Gemini by default (OpenAI, Anthropic, Groq, OpenRouter or Sarvam also work)
```

**The verifier is what makes the output trustworthy.** It runs in the backend (`backend/services/verify.py`) and again in the browser (`frontend/src/data/verify.js`) on every edit:

- A requirement whose quote is not in the transcript is rejected and shown struck through.
- Every number in a requirement must appear in its quote, or be mapped to the spoken words ("50 ← पचास") for a person to confirm.
- AI suggestions are labelled as suggestions, and any suggestion containing a number nobody said is blocked.

**Without API keys** the app still runs end to end on built-in sample data. Every AI or Sarvam feature that is not configured says so clearly in the UI.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the API routes and the full trust model.

## Getting started

### Prerequisites

| Tool | Version |
|---|---|
| Python | 3.10 or newer |
| Node.js | 18 or newer (with npm) |
| API keys (optional) | [Sarvam AI](https://dashboard.sarvam.ai/) and one LLM provider, such as [Google AI Studio](https://aistudio.google.com/apikey) for Gemini |

### 1. Clone the repository

```bash
git clone https://github.com/Harthik777/vaani.git
cd vaani
```

### 2. Start the backend

```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

Create your environment file from the template, then add your keys (see [Configuration](#configuration)):

```bash
# Windows (PowerShell)
Copy-Item .env.example .env
# macOS / Linux
cp .env.example .env
```

Run the server:

```bash
python main.py
```

The API is now at http://localhost:8000. Open http://localhost:8000/api/health to see which features are live.

### 3. Start the frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**.

If the backend runs somewhere other than `http://localhost:8000`, copy `frontend/.env.example` to `frontend/.env` and set `VITE_API_BASE`.

### Optional: offline single-file demo

```bash
cd frontend
npm run build:standalone
```

This writes `vaani-prototype.html` at the project root. Open it in any browser with no server running. It uses sample data only; live AI and Sarvam features need the backend.

## Configuration

All settings live in `backend/.env`. That file is git-ignored, so **never commit real keys**. [`backend/.env.example`](backend/.env.example) lists every option with comments.

The ones you are most likely to change:

| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Turns on Sarvam speech-to-text, text-to-speech, translation and Doc AI |
| `LLM_API_KEY` | Main LLM. The provider is detected from the key prefix: `AIza…`/`AQ.…` Gemini, `gsk_…` Groq, `sk-or-…` OpenRouter, `sk-ant-…` Anthropic, anything else OpenAI |
| `LLM_MODEL`, `LLM_URL` | Override the model, or point at any OpenAI-compatible endpoint |
| `USE_REAL_SARVAM`, `USE_REAL_LLM` | Set to `false` to force sample data even when keys are present |
| `AGENT_LLM` | `main` (default) or `sarvam` to use Sarvam's own chat model for the interview agent |
| `VAANI_CACHE` | `on` (default) caches LLM, voice and translation responses under `backend/data/cache` so a repeated run is instant |
| `FRONTEND_URL`, `PUBLIC_API_URL` | Public URLs used for CORS and share links when you deploy |
| `PUBLISH_API_KEY` | Required to publish portals remotely. Use a long random value |

The frontend has one setting, `VITE_API_BASE`, in `frontend/.env`.

## Using the app

1. **Start.** Pick a language and an accessibility mode (standard, low vision, or typed input for Deaf and hard-of-hearing users).
2. **Speak.** Choose who is talking (Owner, Manager…) and tap the microphone. You can also upload a meeting recording or a photo of notes. To try it without speaking, click **Use 2-speaker meeting demo**.
3. **Agent questions.** Answer the follow-up questions for anything missing. The completeness meter fills as you go.
4. **Review.** Check the extracted requirements, resolve vague wording, and settle any conflicts between speakers.
5. **Approve.** Listen to each requirement and approve or reject it by voice or with the buttons.
6. **BRD + App.** Read, translate, listen to and download the BRD, try the generated app, and share it.

The landing page shows the BRD flow. Older document types (awareness, audit, deals) are available at http://localhost:5173/?modes=all.

## Project structure

```
.
├── backend/                 FastAPI server
│   ├── main.py              App entry point (port 8000)
│   ├── routes/              HTTP endpoints: stt, agent, extract, brd, tts, portals, ...
│   ├── services/            Sarvam and LLM clients, verifier, BRD compiler, exports, cache, config
│   ├── tests/               Python unit tests
│   ├── benchmark.py         Accuracy benchmark for the verifier and conflict detector
│   ├── requirements.txt
│   └── .env.example         Configuration template (copy to .env)
├── frontend/                React + Vite web app
│   ├── src/components/      UI screens (Interview, Verifier, BrdView, Portal, HelpBot, ...)
│   ├── src/data/            Client-side verifier, BRD compiler, exports, sample data
│   ├── src/api/             Backend client
│   ├── tests/               Playwright end-to-end tests
│   └── scripts/             Offline single-file build
├── shared/                  Definitions shared by Python and JavaScript (BRD sections, demo meeting, UI strings)
├── scripts/                 Maintenance scripts
├── docs/                    Presentation deck
├── ARCHITECTURE.md          API routes and trust model
├── BENCHMARK.md             Latest benchmark results
├── CHANGES.md               Change log with reasoning
└── PITCH.md                 Project pitch
```

Runtime data (the SQLite database, response cache and recorded audio) is written to `backend/data/`, which is git-ignored.

## Testing

**Backend unit tests:**

```bash
cd backend
python -m unittest discover -s tests
```

These cover the verifier, agent, conflict detection, BRD drafting, exports, Sarvam request formats, the cache and access control. No API keys are needed.

**End-to-end browser tests:**

```bash
cd frontend
npx playwright install chromium   # first time only
npx playwright test
```

Playwright starts its own frontend and backend with AI turned off. If ports 5173 and 8000 are already in use, set `PW_WEB_PORT` and `PW_API_PORT`. Set `PW_PYTHON` to the Python interpreter that has the backend requirements installed (for example `backend/.venv/Scripts/python.exe`).

**Accuracy benchmark:**

```bash
cd backend
python benchmark.py            # needs keys; add --no-llm to test the verifier only
```

Results are written to [BENCHMARK.md](BENCHMARK.md).

## Limitations

- Live AI steps take a few seconds each (roughly 4 s for the gap check, 15 s for extraction, 35 s for BRD drafting). The BRD is drafted in the background while you approve, and responses are cached.
- Speaker names come from the speaker selected in the UI, not from voice recognition. Uploaded meeting recordings are the exception: Sarvam separates speakers there.
- Approval records who approved and when. It is not a legal electronic signature.
- Audio hashes show a recording was not altered. They do not prove who spoke.

## More documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): API routes, data flow and trust model
- [BENCHMARK.md](BENCHMARK.md): measured verifier and conflict-detection accuracy
- [CHANGES.md](CHANGES.md): what changed and why
- [PITCH.md](PITCH.md): the project pitch
