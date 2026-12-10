import "server-only";
import { env } from "@/lib/config/env";

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try { return JSON.stringify(error); } catch { return "Unknown error"; }
}

function redact(value: string): string {
  let safe = value;
  const secrets = [env.groqApiKey, env.tavilyApiKey, env.geminiApiKey, env.mongodbUri, env.upstashToken]
    .filter((item) => item.length >= 8);
  for (const secret of secrets) safe = safe.split(secret).join("[REDACTED]");
  return safe.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,]+/gi, "$1[REDACTED]")
    .replace(/(api[_-]?key\s*[:=]\s*)[^\s,]+/gi, "$1[REDACTED]");
}

export function logTutorError(id: string, stage: string, error: unknown): void {
  console.error("[Tutor][" + id + "][" + stage + "] " + redact(rawMessage(error)));
}

export function safeTutorError(error: unknown, stage: string, id: string): string {
  const message = rawMessage(error);
  const missing = message.match(/Missing required environment variable:\s*([A-Z0-9_]+)/i);
  if (missing) {
    return "Setup needed: add " + missing[1] + " to .env.local, save the file, then restart npm run dev.";
  }
  const status = Number((error as { status?: number; statusCode?: number } | null)?.status
    ?? (error as { statusCode?: number } | null)?.statusCode ?? 0);
  const lower = message.toLowerCase();
  if (status === 401 || status === 403 || /invalid api key|unauthorized|permission denied/.test(lower)) {
    const variable = stage.toLowerCase().includes("search") ? "TAVILY_API_KEY"
      : stage.toLowerCase().includes("file") ? "GROQ_API_KEY / GEMINI_API_KEY"
      : stage.toLowerCase().includes("voice") ? "GEMINI_API_KEY" : "GROQ_API_KEY";
    return "The " + (stage.toLowerCase().includes("search") ? "web search" : "AI") +
      " service rejected its credentials. Verify " + variable + " in .env.local and restart the app.";
  }
  if (status === 429 || /rate.?limit|quota exceeded|resource exhausted/.test(lower)) {
    const exhausted = /quota exceeded|resource exhausted|insufficient_quota|billing.*(limit|disabled)/.test(lower);
    const provider = stage.toLowerCase().includes("search") ? "web search provider" : "AI provider";
    return exhausted
      ? "The " + provider + " has no available API quota for this request. Restore its quota or billing to continue. Diagnostic ID: " + id + "."
      : "The " + provider + " is temporarily rate-limiting requests. Wait for the limit window to reset, then send again. Diagnostic ID: " + id + ".";
  }
  if (/model.*(not found|does not exist|unsupported)|unsupported.*model|not_found/.test(lower)) {
    return "The selected model is not available for this API key. Check the model name in .env.local; Tutor's recommended Live model is gemini-3.8-live.";
  }
  if (/enotfound|econnrefused|etimedout|timeout|fetch failed|network error|server selection/.test(lower)) {
    return "Tutor could not reach the " + stage.toLowerCase() + " service. Check your internet connection and that the database/provider is online.";
  }
  return "Tutor hit a problem during " + stage.toLowerCase() +
    ". Diagnostic ID: " + id + ". Open the PowerShell window running npm run dev for the matching server log.";
}
