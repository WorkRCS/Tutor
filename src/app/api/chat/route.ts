import { NextResponse } from "next/server";
import { AIMessage, HumanMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getAIEngineCandidates } from "@/lib/core/ai-engine";
import { createTutorAgent } from "@/lib/core/agent-graph";
import { searchWeb, extractWebPages, toSources } from "@/lib/core/search-engine";
import { analyseUpload, attachmentPrompt } from "@/lib/core/vision-engine";
import { appendConversationMessage, loadConversation } from "@/lib/db/mongodb";
import { logTutorError, safeTutorError } from "@/lib/core/error-handler";
import type { ChatAttachment, ChatMessage, ChatSource } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => typeof part === "string" ? part
      : part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text) : "").join("");
  }
  return "";
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "The upload could not be read. Please try attaching the file again." }, { status: 400 });
  }

  const message = String(form.get("message") ?? "").trim();
  const conversationId = String(form.get("conversationId") ?? crypto.randomUUID());
  const files = form.getAll("files").filter((item): item is File => item instanceof File && item.size > 0);
  if (!message && !files.length) return NextResponse.json({ error: "Write a message or attach a file." }, { status: 400 });
  if (files.length > 3) return NextResponse.json({ error: "Attach up to 3 files per message." }, { status: 400 });

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      const send = (event: Record<string, unknown>) => {
        if (request.signal.aborted) return;
        try { controller.enqueue(encoder.encode("data: " + JSON.stringify(event) + "\n\n")); } catch {}
      };
      const diagnosticId = crypto.randomUUID().slice(0, 8);
      let stage = "starting request";

      void (async () => {
        try {
          request.signal.throwIfAborted();
          send({ type: "status", status: "thinking", label: "Thinking" });

          stage = "conversation history";
          let previous: Awaited<ReturnType<typeof loadConversation>> = null;
          try {
            previous = await loadConversation(conversationId);
          } catch (error) {
            if (!request.signal.aborted) {
              logTutorError(diagnosticId, stage + " (continuing without history)", error);
              send({ type: "warning", message: "Previous chat messages could not be loaded. Tutor will answer this turn without the earlier conversation context." });
            }
          }
          request.signal.throwIfAborted();

          stage = "file analysis";
          const attachments: ChatAttachment[] = [];
          for (const file of files) {
            request.signal.throwIfAborted();
            send({ type: "status", status: "analysing", label: "Analysing " + file.name });
            attachments.push(await analyseUpload(file, message));
            request.signal.throwIfAborted();
          }

          const title = previous?.title || (message || files[0]?.name || "New chat").slice(0, 72);
          const userMessage: ChatMessage = {
            id: crypto.randomUUID(), role: "user", content: message,
            createdAt: new Date().toISOString(), attachments,
          };

          stage = "saving conversation";
          let persistenceAvailable = true;
          try {
            await appendConversationMessage(conversationId, title, userMessage);
          } catch (error) {
            persistenceAvailable = false;
            if (!request.signal.aborted) {
              logTutorError(diagnosticId, stage + " (continuing without persistence)", error);
              send({ type: "warning", message: "Chat history could not connect to the database. Tutor will continue this reply, but it may not appear in Recent chats." });
            }
          }
          request.signal.throwIfAborted();

          const history = (previous?.messages ?? []).slice(-12);
          const systemText = [
            "You are Tutor, a helpful, accurate and thoughtful AI assistant.",
            "Detect the language and writing system of the latest user message. Answer in that exact language; do not switch languages unless the user asks. English input gets English, Bengali input gets Bengali, Hindi input gets Hindi, and so on.",
            "Be concise by default to conserve tokens, but obey requested length: short means brief; detailed or long means comprehensive. Do not omit essential facts, steps, or caveats merely to be short.",
            "Use clear Markdown formatting. Use headings and concise lists for explanations, tables for comparisons or structured data, numbered steps for procedures, checklists for tasks, and code fences for code.",
            "When the user asks for a chart or graph, or a visual data comparison materially clarifies numeric data, include a fenced chart block containing valid JSON with this schema: {\"type\":\"bar|line|area|pie|flow\",\"title\":\"...\",\"description\":\"...\",\"labels\":[\"...\"],\"series\":[{\"name\":\"...\",\"values\":[1,2]}],\"nodes\":[{\"id\":\"step1\",\"label\":\"...\"},{\"id\":\"step2\",\"label\":\"...\"}],\"edges\":[{\"from\":\"step1\",\"to\":\"step2\",\"label\":\"...\"}],\"xLabel\":\"...\",\"yLabel\":\"...\"}. Numeric values must align with labels. Never invent data; identify estimates or unknowns clearly.",
            "For step-by-step tasks, present complete ordered steps. For comparisons, use a table. For plans, produce usable schedules/checklists. For a requested PDF, give a complete, well-structured document that can be exported with the response download action.",
            "Use uploaded file analysis as source material. Be explicit when a file is unclear or incomplete.",
            "Use web_search only when the request needs current or recent facts, external verification, live website information, reliable citations, or niche facts you cannot answer confidently. Do not use tools for ordinary explanations, stable general knowledge, calculations, translation, rewriting, brainstorming, or other tasks that can be answered directly.",
            "Do not search just to appear thorough. Prefer a direct answer when live evidence is not necessary. If one focused search is enough, do not make another. Use a second search only when an important part of the question remains unanswered.",
            "When web sources are provided, cite them with Markdown links and distinguish sourced facts from your own explanation.",
            "Never claim that you searched or opened a source unless the search tool actually returned it.",
            "If the web_search tool reports it is unavailable, answer only what you can support and clearly state that live web verification was unavailable.",
            "Do not reveal internal provider, SDK, API or infrastructure details.",
          ].join("\n");
          const historyMessages: BaseMessage[] = history.map((item) => item.role === "assistant"
            ? new AIMessage(item.content)
            : new HumanMessage([item.content, attachmentPrompt(item.attachments ?? [])].filter(Boolean).join("\n\n")));
          const prompt = [message || "Please analyse the attached file(s).", attachmentPrompt(attachments)].filter(Boolean).join("\n\n");

          let sources: ChatSource[] = [];
          let searchCalls = 0;
          let writingStatusSent = false;
          const searchTool = tool(async ({ query }) => {
            request.signal.throwIfAborted();
            searchCalls += 1;
            if (searchCalls > 2) return "Two focused web searches have already been completed for this message. Use the available results and answer without searching again.";
            send({ type: "status", status: "searching", label: "Searching the web" });
            let search: Awaited<ReturnType<typeof searchWeb>>;
            try {
              search = await searchWeb(query);
            } catch (error) {
              if (request.signal.aborted) throw error;
              logTutorError(diagnosticId, "web search", error);
              send({ type: "warning", message: safeTutorError(error, "web search", diagnosticId) });
              return "Live web search was unavailable for this request. Do not fabricate sources. Give a careful answer from existing knowledge, state that current web verification was unavailable, and suggest retrying web search.";
            }

            request.signal.throwIfAborted();
            const found = toSources(search.results);
            sources = [...sources.filter((source) => !found.some((item) => item.url === source.url)), ...found];
            send({ type: "sources", sources });
            if (!search.results.length) return "No relevant web results were found.";

            sources = sources.map((source) => found.some((item) => item.url === source.url) ? { ...source, status: "reading" } : source);
            send({ type: "status", status: "reading", label: "Reviewing selected sources" });
            send({ type: "sources", sources });

            let extracted: Array<{ url: string; content: string }> = [];
            try {
              extracted = await extractWebPages(search.results.slice(0, 3).map((item) => item.url));
            } catch (error) {
              if (request.signal.aborted) throw error;
              logTutorError(diagnosticId, "source extraction", error);
              sources = sources.map((source) => found.some((item) => item.url === source.url) ? { ...source, status: "found" } : source);
              send({ type: "sources", sources });
            }
            request.signal.throwIfAborted();
            sources = sources.map((source) => found.some((item) => item.url === source.url)
              ? { ...source, status: extracted.some((item) => item.url === source.url && item.content) ? "read" : "found" }
              : source);
            send({ type: "sources", sources });
            send({ type: "status", status: "thinking", label: "Preparing an answer" });
            return JSON.stringify({
              searchResults: search.results.map((item) => ({ title: item.title, url: item.url, snippet: item.content })),
              openedPages: extracted,
            }).slice(0, 36000);
          }, {
            name: "web_search",
            description: "Search the public web for current facts, niche information, verification and sources. Use concise, focused queries.",
            schema: z.object({ query: z.string().min(3).describe("A focused web search query") }),
          });

          stage = "AI response generation";
          const modelCandidates = await getAIEngineCandidates();
          const agent = createTutorAgent(modelCandidates, [searchTool], (token) => {
            if (!writingStatusSent) {
              writingStatusSent = true;
              send({ type: "status", status: "writing", label: "Writing response" });
            }
            send({ type: "token", token });
          }, (label) => send({ type: "status", status: "switching", label }));
          const result = await agent.invoke(
            { messages: [new SystemMessage(systemText), ...historyMessages, new HumanMessage(prompt)] },
            { recursionLimit: 8, signal: request.signal },
          );
          const finalMessage = result.messages[result.messages.length - 1];
          const answer = textOf(finalMessage?.content);
          if (!answer) throw new Error("The assistant did not return a final answer.");

          const assistantMessage: ChatMessage = {
            id: crypto.randomUUID(), role: "assistant", content: answer,
            createdAt: new Date().toISOString(), sources,
          };
          if (persistenceAvailable) {
            stage = "saving response";
            try {
              await appendConversationMessage(conversationId, title, assistantMessage);
            } catch (error) {
              logTutorError(diagnosticId, stage + " (answer preserved)", error);
              send({ type: "warning", message: "Your answer is ready, but it could not be saved to chat history. Check the database connection." });
            }
          }
          send({ type: "done", conversationId, messageId: assistantMessage.id });
        } catch (error) {
          if (request.signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
          logTutorError(diagnosticId, stage, error);
          send({ type: "error", message: safeTutorError(error, stage, diagnosticId), diagnosticId });
        } finally {
          try { controller.close(); } catch {}
        }
      })();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}