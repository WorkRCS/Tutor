import "server-only";
import { env } from "@/lib/config/env";
import {storeTutorDiagnostic} from "@/lib/db/mongodb";

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try { return JSON.stringify(error); } catch { return "Unknown error"; }
}

function redact(value: string): string {
  let safe = value;
  const secrets = [env.groqApiKey, env.tavilyApiKey, env.geminiApiKey, env.mongodbUri, env.upstashToken, env.cloudflareApiToken]
    .filter((item) => item.length >= 8);
  for (const secret of secrets) safe = safe.split(secret).join("[REDACTED]");
  return safe.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,]+/gi, "$1[REDACTED]")
    .replace(/(api[_-]?key\s*[:=]\s*)[^\s,]+/gi, "$1[REDACTED]");
}

export function logTutorError(id: string, stage: string, error: unknown): void {
  const safeMessage=redact(rawMessage(error));
  const status=Number((error as {status?:number;statusCode?:number}|null)?.status??(error as {statusCode?:number}|null)?.statusCode??0);
  console.error("[Tutor][" + id + "][" + stage + "] " + safeMessage);
  void storeTutorDiagnostic(id,stage,safeMessage,status).catch(()=>{});
}

export function safeTutorError(error: unknown, _stage: string, id: string): string {
  const message = rawMessage(error);
  const missing = message.includes("Missing required environment variable:");
  if (missing) {
    return "A required connection has not been configured on the Tutor server. Check the server's .env.local settings and restart Tutor.";
  }
  const status = Number((error as { status?: number; statusCode?: number } | null)?.status
    ?? (error as { statusCode?: number } | null)?.statusCode ?? 0);
  const lower = message.toLowerCase();
  if (status === 401 || status === 403 || /invalid api key|unauthorized|permission denied/.test(lower)) {
    return "Tutor could not authenticate a required service. Check the server-side connection settings.";
  }
  if (status === 429 || /rate.?limit|quota exceeded|resource exhausted/.test(lower)) {
    const exhausted = /quota exceeded|resource exhausted|insufficient_quota|billing.*(limit|disabled)/.test(lower);
    return exhausted
      ? "Tutor's current service quota has been reached. Restore the service quota or retry after it becomes available. Diagnostic ID: " + id + "."
      : "Tutor is temporarily being rate-limited. Retry after the limit window resets. Diagnostic ID: " + id + ".";
  }
  if (/model.*(not found|does not exist|unsupported)|unsupported.*model|not_found/.test(lower)) {
    return "No compatible Tutor model is currently available. Check the server configuration and model access.";
  }
  if (/invalid.*request|malformed.*request|bad request/.test(lower)) {
    return "The AI service rejected this request format. Check the task input and model compatibility. Diagnostic ID: " + id + ".";
  }
  if (/enotfound|econnrefused|etimedout|timeout|fetch failed|network error|server selection/.test(lower)) {
    return "Tutor could not reach a required service. Check the server's network connection and service availability.";
  }
  return "Tutor couldn't complete this step. Diagnostic ID: " + id + ". Check the Tutor server log for details.";
}
