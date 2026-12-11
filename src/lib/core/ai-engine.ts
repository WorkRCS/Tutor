import "server-only";
import {ChatGroq} from "@langchain/groq";
import Groq from "groq-sdk";
import {env} from "@/lib/config/env";
import type {BaseChatModel} from "@langchain/core/language_models/chat_models";

export type TutorEffort="low"|"medium"|"high";
export type TutorModelCandidate={
  model:BaseChatModel;
  provider:"Groq";
  modelId:string;
};

const GROQ_CHAT_FALLBACKS=[
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "qwen/qwen3.8-27b",
  "minimaxai/minimax-m2.7",
  "meta-models/muse-spark-open"
];
let groqCache:{expiresAt:number;ids:string[]}|null=null;

async function availableGroqModels(apiKey:string):Promise<string[]>{
  if(groqCache&&groqCache.expiresAt>Date.now())return groqCache.ids;
  try{
    const response=await new Groq({apiKey,timeout:3500}).models.list();
    const ids=response.data.map(model=>model.id);
    groqCache={expiresAt:Date.now()+45_000,ids};
    return ids;
  }catch{return [];}
}

/**
 * Chat, coding and file-analysis requests are intentionally Groq-only.
 * Gemini is reserved for the dedicated Live conversation engine.
 * Model discovery is used to skip unavailable Groq IDs without crossing providers.
 */
export async function getAIEngineCandidates(thinking:boolean|TutorEffort=true):Promise<TutorModelCandidate[]>{
  const effort:TutorEffort|undefined=typeof thinking==="string"?thinking:thinking?"low":undefined;
  const apiKey=env.groqApiKey;
  if(!apiKey)throw new Error("GROQ_API_KEY is required for Tutor chat and Tutor X coding. Gemini is reserved for Live conversations.");

  const preferred=Array.from(new Set([env.groqModel,...GROQ_CHAT_FALLBACKS].filter(Boolean)));
  const available=await availableGroqModels(apiKey);
  const compatible=available.filter(model=>!/(whisper|guard|embedding|speech|tts|audio|transcribe)/i.test(model));
  const models=compatible.length
    ?[...preferred.filter(model=>compatible.includes(model)),...compatible.filter(model=>!preferred.includes(model))]
    :preferred;
  if(!models.length)throw new Error("No Groq chat models are configured. Set GROQ_MODEL or check GROQ_API_KEY.");

  return models.map(model=>{
    const isQwen=/qwen3/i.test(model);
    const isGptOss=/gpt-oss/i.test(model);
    const modelOptions={
      apiKey,
      model,
      temperature:0.35,
      maxTokens:4096,
      timeout:30_000,
      maxRetries:0,
      ...(isQwen&&effort?{reasoningEffort:effort,reasoningFormat:"hidden" as const}:{}),
      ...(isGptOss&&effort?{reasoningEffort:effort}:{})
    };
    return {model:new ChatGroq(modelOptions),provider:"Groq" as const,modelId:model};
  });
}
