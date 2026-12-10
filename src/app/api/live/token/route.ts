import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { env, requireEnv } from "@/lib/config/env";
import { logTutorError, safeTutorError } from "@/lib/core/error-handler";

export const runtime = "nodejs";

export async function POST() {
  try {
    const ai = new GoogleGenAI({
      apiKey: requireEnv(env.geminiApiKey, "GEMINI_API_KEY"),
      httpOptions: { apiVersion: "v1beta" },
    });
    const model = requireEnv(env.geminiLiveModel, "GEMINI_LIVE_MODEL");
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(),
        liveConnectConstraints: {
          model,
          config: {
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction:
              "You are Tutor, a warm, concise and helpful voice assistant. Speak naturally and answer in the language used by the person.",
          },
        },
      },
    });
    return NextResponse.json({ token: token.name, model });
  } catch (error) {
    const diagnosticId = crypto.randomUUID().slice(0, 8);
    logTutorError(diagnosticId, "Live voice", error);
    return NextResponse.json(
      { error: safeTutorError(error, "Live voice", diagnosticId), diagnosticId },
      { status: 503 },
    );
  }
}