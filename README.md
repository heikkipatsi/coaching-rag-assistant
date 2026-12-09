# coaching-rag-assistant

A prototype of a retrieval-augmented (RAG) chatbot for the clients of a fictional online coaching company. It answers questions about training, recovery, nutrition and the company's own practices from a small curated knowledge base, and shows which sources were retrieved. The user interface and the knowledge base are in Finnish.

This is the practical part of a bachelor's thesis at Oulu University of Applied Sciences.

## How it works

```
Browser ⇄ Frontend (React) ⇄ Backend (Express) → Voyage AI (embeddings)
                                               → PostgreSQL + pgvector
                                               → Claude (Anthropic API)
```

1. **Ingest** (once, or when the corpus changes): the Markdown documents in `data/corpus/` are split at `##` headings, embedded and stored in pgvector.
2. **Query** (every question): the question is embedded, the 3 closest chunks are retrieved by cosine distance, and Claude is instructed to answer using only those chunks. If they do not contain the answer, it is instructed to say so and refer the client to their coach.

The "not found" behaviour relies on the prompt only. There is no distance threshold, so three sources are listed even when the answer is a refusal.

## Requirements

- Node.js 24 or newer
- Docker Desktop (or Docker Engine with Compose)
- An [Anthropic API](https://console.anthropic.com/) key and a [Voyage AI](https://www.voyageai.com/) key. Both are paid services.

## Setup

1. Create the environment file in the repository root:

   ```bash
   cp .env.example .env        # PowerShell: Copy-Item .env.example .env
   ```

   Fill in:

   | Variable | Value |
   |---|---|
   | `ANTHROPIC_API_KEY` | your Anthropic key |
   | `ANTHROPIC_MODEL` | model ID, e.g. `claude-sonnet-5-5` |
   | `VOYAGE_API_KEY` | your Voyage AI key |
   | `VOYAGE_MODEL` | `voyage-4` (the database column expects 1024 dimensions) |
   | `POSTGRES_PASSWORD` | any password for the local database (required) |

   The other variables have working defaults. Never commit `.env`.

2. Start the database (in the repository root):

   ```bash
   docker compose up -d --wait
   ```

3. Install the backend and load the corpus into the database:

   ```bash
   cd app-backend
   npm ci
   npm run ingest
   ```

4. Install the frontend:

   ```bash
   cd ../app-frontend
   npm ci
   ```

## Running

Use two terminals:

```bash
cd app-backend && npm run dev     # API on http://localhost:3001
cd app-frontend && npm run dev    # UI on http://localhost:5173
```

Open http://localhost:5173. In development, Vite proxies `/api` requests to the backend.

The background image (`app-frontend/public/tausta.jpg`, resized) is [from Pexels](https://www.pexels.com/fi-fi/kuva/kuntosali-sisalla-tyhja-treenivalineet-9545907/) and used under the [Pexels License](https://www.pexels.com/license/).

## API

```bash
curl http://localhost:3001/api/health

curl -X POST http://localhost:3001/api/chat \
  -H "Content-Type: application/json" \
  -d '{"question": "Miten peruutan?"}'
```

`POST /api/chat` takes:

- `question` (string, required, at most 500 characters)
- `mode` (optional): `"L2"` (default) uses retrieval; `"L1"` asks the model without retrieval and exists only for the evaluation comparison

It returns `{ answer, sources: [{ docTitle, section, sourceUrl, distance }] }`.

Send the request body as UTF-8. Some Windows shells mangle Finnish characters (ä, ö) in `curl` arguments.

## Command line and evaluation

Run in `app-backend/`:

| Command | What it does |
|---|---|
| `npm run ask "Kysymys"` | answers one question with retrieval and prints the retrieved chunks |
| `npm run ask:l1 "Kysymys"` | answers without retrieval |
| `npm run eval:check` | validates `eval/questions.json` |
| `npm run eval` | runs the questions in L1 and L2 and writes the results to `eval/results/` (not committed) |

## Project structure

```
app-backend/    Express API, chunking, embeddings, search, evaluation script
app-frontend/   React chat UI (Vite + TypeScript)
data/corpus/    knowledge base (Markdown with front matter)
eval/           evaluation questions
```

## Limitations

This is a prototype, not a production service:

- No authentication or rate limiting.
- The backend is stateless: the chat history exists only in the browser, so follow-up questions do not see earlier messages.
- No streaming; the answer appears when it is complete.
- The development proxy is the only way the frontend reaches the backend; there is no production deployment setup.
- The company and its documents are fictional. The assistant does not give medical advice.
