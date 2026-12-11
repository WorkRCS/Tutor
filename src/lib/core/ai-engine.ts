import "server-only";
import {ChatGroq} from "@langchain/groq";
import {ChatGoogle} from "@langchain/google/node";
import Groq from "groq-sdk";
import {env} from "@/lib/config/env";
import type {BaseChatModel} from "@langchain/core/language_models/chat_models";

export type TutorEffort="low"|"medium"|"high";
export type TutorModelCandidate={
  model:BaseChatModel;
  provider:"Groq"|"Gemini";
  modelId:string;
};

// Explicitly allow-list text-generation models verified for Groq tool use.
 // The /models catalogue also contains speech, transcription and safety models;
 // those must never be passed to ChatGroq as a chat/function-calling model.
const GROQ_CHAT_FALLBACKS=[
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "minimaxai/minimax-m2.7",
  "meta-models/muse-spark-open",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant"
];
const GROQ_NON_CHAT_MODEL=/whisper|orpheus|guard|embedding|embed|speech|tts|audio|transcrib|moderation|ocr|image/i;
const GEMINI_CHAT_FALLBACKS=[
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite"
];
type GeminiModelInfo={name?:string;supportedGenerationMethods?:string[]};
let groqCache:{expiresAt:number;ids:string[]}|null=null;
let geminiCache:{expiresAt:number;ids:string[]}|null=null;

async function availableGroqModels(apiKey:string):Promise<string[]>{
  if(groqCache&&groqCache.expiresAt>Date.now())return groqCache.ids;
  try{
    const response=await new Groq({apiKey,timeout:3500}).models.list();
    const ids=response.data.map(model=>model.id);
    groqCache={expiresAt:Date.now()+45_000,ids};
    return ids;
  }catch{return [];}
}

async function availableGeminiModels(apiKey:string):Promise<string[]>{
  if(geminiCache&&geminiCache.expiresAt>Date.now())return geminiCache.ids;
  try{
    const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",{
      headers:{"x-goog-api-key":apiKey},
      cache:"no-store",
      signal:AbortSignal.timeout(3500)
    });
    if(!response.ok)return [];
    const data=await response.json() as {models?:GeminiModelInfo[]};
    const models=(data.models??[])
      .filter(model=>model.name&&model.supportedGenerationMethods?.includes("generateContent"))
      .map(model=>String(model.name).replace(/^models\//,""))
      .filter(model=>/^(?:gemini-)/i.test(model)&&!/(live|embedding|embed|image|tts|transcrib|speech|audio|robotics)/i.test(model));
    geminiCache={expiresAt:Date.now()+60_000,ids:models};
    return models;
  }catch{return [];}
}

/**
 * Chat and Tutor X use the same LangChain agent with ordered Groq and Gemini
 * candidates. Vision/file extraction remains in the dedicated vision engine. Model discovery skips unavailable IDs when the
 * provider catalogue can be reached; curated fallbacks still allow recovery
 * when catalogue discovery is temporarily unavailable.
 */
export async function getAIEngineCandidates(thinking:boolean|TutorEffort=true):Promise<TutorModelCandidate[]>{
  const effort:TutorEffort|undefined=typeof thinking==="string"?thinking:thinking?"low":undefined;
  const candidates:TutorModelCandidate[]=[];

  if(env.groqApiKey){
    const preferred=Array.from(new Set([env.groqModel,...GROQ_CHAT_FALLBACKS].filter(Boolean)));
    const available=await availableGroqModels(env.groqApiKey);
    const eligible=preferred.filter(model=>!GROQ_NON_CHAT_MODEL.test(model));
    // Discovery validates preferred chat IDs; it is not itself a model allow-list.
    // In particular, Groq also lists Orpheus speech-generation models.
    const models=available.length
      ?eligible.filter(model=>available.includes(model))
      :eligible;
    const uniqueModels=Array.from(new Set(models));

    for(const modelId of uniqueModels){
      const isQwen=/qwen3/i.test(modelId);
      const isGptOss=/gpt-oss/i.test(modelId);
      const modelOptions={
        apiKey:env.groqApiKey,
        model:modelId,
        temperature:0.35,
        maxTokens:4096,
        timeout:30_000,
        maxRetries:0,
        ...(isQwen&&effort?{reasoningEffort:effort,reasoningFormat:"hidden" as const}:{}),
        ...(isGptOss&&effort?{reasoningEffort:effort}:{})
      };
      candidates.push({model:new ChatGroq(modelOptions),provider:"Groq",modelId});
    }
  }

  if(env.geminiApiKey){
    const preferred=Array.from(new Set([env.geminiChatModel,...GEMINI_CHAT_FALLBACKS].filter(Boolean)));
    const available=await availableGeminiModels(env.geminiApiKey);
    const models=available.length
      ?[...preferred.filter(model=>available.includes(model)),...available.filter(model=>!preferred.includes(model))]
      :preferred;

    for(const modelId of models){
      candidates.push({
        model:new ChatGoogle({
          apiKey:env.geminiApiKey,
          model:modelId,
          temperature:0.35,
          maxOutputTokens:4096,
          maxRetries:0
        }),
        provider:"Gemini",
        modelId
      });
    }
  }

  if(!candidates.length){
    throw new Error("Configure at least one chat provider: GROQ_API_KEY or GEMINI_API_KEY. Tutor can use both for automatic failover.");
  }
  return candidates;
}
