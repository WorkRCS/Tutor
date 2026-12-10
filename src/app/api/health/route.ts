import { NextResponse } from "next/server";
import Groq from "groq-sdk";
import { GoogleGenAI } from "@google/genai";
import { tavily } from "@tavily/core";
import { env } from "@/lib/config/env";
import { getDatabase } from "@/lib/db/mongodb";
import { getRedisClient } from "@/lib/core/cache-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Check = {
  id: string;
  label: string;
  status: "connected" | "missing" | "error" | "optional";
  message: string;
};

function missing(id: string, label: string, variable: string): Check {
  return { id, label, status: "missing", message: "Add " + variable + " to .env.local, save, then restart npm run dev." };
}

function providerMessage(error: unknown, label: string): string {
  const status = Number((error as { status?: number; statusCode?: number } | null)?.status
    ?? (error as { statusCode?: number } | null)?.statusCode ?? 0);
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (status === 401 || status === 403 || /unauthorized|invalid api key|permission denied/.test(message)) {
    return label + " rejected the credential. Recheck the corresponding key in .env.local.";
  }
  if (status === 404 || /not found|not_found|model.*does not exist/.test(message)) {
    return label + " could not find the configured model or resource. Check the model ID in .env.local.";
  }
  if (status === 429 || /quota|rate.?limit|resource exhausted/.test(message)) {
    return label + " is reachable, but its current quota or rate limit was reached.";
  }
  if (/timeout|enotfound|econnrefused|fetch failed|network/.test(message)) {
    return label + " could not be reached. Check your internet connection and provider status.";
  }
  return label + " connection could not be verified. Check the PowerShell server log for details.";
}

async function checkGroq(): Promise<Check> {
  if (!env.groqApiKey) return missing("groq", "AI brain + vision", "GROQ_API_KEY");
  try {
    const client = new Groq({ apiKey: env.groqApiKey, timeout: 8000 });
    const response = await client.models.list();
    const available = new Set(response.data.map((item) => item.id));
    const required = [env.groqModel, env.groqVisionModel];
    const absent = required.filter((model) => !available.has(model));
    if (absent.length) return {
      id: "groq", label: "AI brain + vision", status: "error",
      message: "Credential accepted, but these configured models are unavailable: " + absent.join(", ") + ".",
    };
    return { id: "groq", label: "AI brain + vision", status: "connected", message: "API key accepted; both configured models are listed." };
  } catch (error) {
    return { id: "groq", label: "AI brain + vision", status: "error", message: providerMessage(error, "Groq") };
  }
}

async function checkTavily(): Promise<Check> {
  if (!env.tavilyApiKey) return missing("tavily", "Web search", "TAVILY_API_KEY");
  try {
    const client = tavily({ apiKey: env.tavilyApiKey });
    await client.search("Tutor web search connectivity check", { searchDepth: "basic", maxResults: 1 });
    return { id: "tavily", label: "Web search", status: "connected", message: "Search API accepted the key and returned successfully." };
  } catch (error) {
    return { id: "tavily", label: "Web search", status: "error", message: providerMessage(error, "Web search") };
  }
}

async function checkGeminiModel(model: string, id: string, label: string): Promise<Check> {
  if (!env.geminiApiKey) return missing(id, label, "GEMINI_API_KEY");
  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model),
      { headers: { "x-goog-api-key": env.geminiApiKey }, cache: "no-store", signal: AbortSignal.timeout(8000) },
    );
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: { message?: string } };
      const error = Object.assign(new Error(body.error?.message || "Gemini model check failed"), { status: response.status });
      return { id, label, status: "error", message: providerMessage(error, "Gemini") + " Configured model: " + model };
    }
    return { id, label, status: "connected", message: "Gemini API key accepted; " + model + " is available." };
  } catch (error) {
    return { id, label, status: "error", message: providerMessage(error, "Gemini") };
  }
}

async function checkMongo(): Promise<Check> {
  if (!env.mongodbUri) return missing("mongodb", "Conversation history", "MONGODB_URI");
  try {
    await (await getDatabase()).command({ ping: 1 });
    return { id: "mongodb", label: "Conversation history", status: "connected", message: "MongoDB responded to ping." };
  } catch (error) {
    return { id: "mongodb", label: "Conversation history", status: "error", message: providerMessage(error, "MongoDB") };
  }
}

async function checkRedis(): Promise<Check> {
  const client = getRedisClient();
  if (!client) return {
    id: "redis", label: "Search cache", status: "optional",
    message: "Upstash Redis is not configured. Search still works without caching.",
  };
  try {
    await client.ping();
    return { id: "redis", label: "Search cache", status: "connected", message: "Upstash Redis responded to ping." };
  } catch (error) {
    return { id: "redis", label: "Search cache", status: "error", message: providerMessage(error, "Upstash Redis") };
  }
}

export async function GET() {
  const services = await Promise.all([
    checkGroq(),
    checkTavily(),
    checkGeminiModel(env.geminiLiveModel, "gemini-live", "Live voice"),
    checkGeminiModel(env.geminiDocumentModel, "gemini-docs", "Scanned PDF analysis"),
    checkMongo(),
    checkRedis(),
  ]);
  const required = services.filter((item) => item.status !== "optional");
  const ready = required.every((item) => item.status === "connected");
  return NextResponse.json(
    { ready, checkedAt: new Date().toISOString(), services },
    { headers: { "Cache-Control": "no-store" } },
  );
}
