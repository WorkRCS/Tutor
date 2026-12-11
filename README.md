# Tutor

A lightweight, ChatGPT-style AI chat application built with Next.js. The application is branded only as **Tutor**; infrastructure and model providers are hidden behind server-side adapters.

## Features

- Streaming chat with a LangChain + LangGraph stateful agent loop and bounded tool execution.
- Web search with live search/read activity and clickable source cards.
- Image understanding through the configured vision model.
- PDF, DOCX, TXT, Markdown and CSV attachments. Text PDFs are extracted before analysis; scanned PDFs can use the existing document-analysis integration.
- Gemini Live one-to-one voice sessions using short-lived, single-use session tokens and a bidirectional WebSocket connection.
- MongoDB conversation history and Upstash Redis search caching.
- Responsive mobile, tablet and desktop chat UI with compact-density and reduced-motion preferences.
- In-app connection diagnostics for Groq, Tavily, Gemini, MongoDB and Upstash Redis.
- Database history persistence is best-effort: transient MongoDB outages do not block an AI response.
- LangGraph `StateGraph` + `ToolNode` loop with a bounded recursion limit and streamed model output.

## Requirements

- Node.js 22+
- MongoDB connection string
- Upstash Redis REST URL and token
- At least one chat provider API key: Groq (`GROQ_API_KEY`) or Gemini (`GEMINI_API_KEY`). Configure both for cross-provider chat and Tutor X failover.
- Tavily API key (for web search)
- Gemini API key for Gemini chat failover and Live voice

## Local setup

```bash
git clone https://github.com/WorkRCS/Tutor.git
cd Tutor
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

Fill in the values in `.env.local`. Tutor discovers compatible Groq chat/vision models and Gemini `generateContent`/Live capabilities at runtime. `GROQ_MODEL` and `GEMINI_CHAT_MODEL` are optional preferences; blank values use the compatible discovered defaults. Chat and Tutor X prefer configured Groq candidates, then fail over to compatible Gemini chat candidates before any response text is sent. Live voice uses the app's server-selected Gemini model and remains separate from text chat. Tutor's identity and authorship are fixed to the Tutor company and its development team, independent of the underlying model provider. Never commit that file. Provider keys are only read by server-side modules; do not add `NEXT_PUBLIC_` to secret names.

## Environment

See [`.env.example`](.env.example). Configure at least one chat provider (`GROQ_API_KEY` or `GEMINI_API_KEY`); both are recommended for cross-provider failover. `GROQ_MODEL` and `GEMINI_CHAT_MODEL` are optional preferred model IDs. Tutor checks compatible model availability and builds a provider-aware fallback order. Failover cannot bypass account-wide quota exhaustion, revoked credentials, unavailable model access, or a network outage affecting both providers.

## Upload support

- Images: PNG, JPEG and WebP (vision analysis).
- Documents: PDF, DOCX, TXT, MD and CSV.
- Maximum 3 files per message; 10 MB per file.
- Files are processed in memory and are not stored as binary blobs. Only attachment names, types and generated analysis summaries are saved with chat messages.
- For scanned/image-only PDFs, configure `GEMINI_DOCUMENT_MODEL` so the document fallback can inspect the PDF.

## Notes

- This starter deliberately has no accounts, payments, admin console, file-storage service or vector database.
- Conversation data is stored in the configured MongoDB database. The starter is intended for a trusted/private deployment until authentication and per-user authorization are added.
- The live voice endpoint returns an ephemeral session token; the permanent Gemini API key is never sent to the browser.
- Search source domains and URLs are real source metadata and remain visible so answers can be checked.

## Scripts

- `npm run dev` — local development
- `npm run build` — production build
- `npm run start` — run production build
- `npm run lint` — ESLint
- `npm run typecheck` — TypeScript check
