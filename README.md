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
- Groq API key
- Tavily API key
- Gemini API key (for Live voice and scanned-PDF fallback)

## Local setup

```bash
git clone https://github.com/WorkRCS/Tutor.git
cd Tutor
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

Fill in the values in `.env.local`. Tutor discovers active Groq chat/vision models and Gemini chat, Live and GenerateContent capabilities at runtime. Model IDs are optional preferences, not required environment variables. Normal chat can fail over between compatible Groq and Gemini models before any response text is sent. Live voice uses the app's server-selected default; the model and voice implementation remain hidden from the chat interface. Never commit that file. Provider keys are only read by server-side modules; do not add `NEXT_PUBLIC_` to secret names.

## Environment

See [`.env.example`](.env.example). Only provider API keys and storage credentials are required. Tutor checks which compatible models your keys currently expose and builds a fallback order from those. If one provider is unavailable, normal chat can try the other provider. Failover cannot bypass an account-wide quota exhaustion, revoked credentials or a network outage affecting both providers.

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
