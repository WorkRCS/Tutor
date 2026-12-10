import "server-only";
import {ChatGroq} from "@langchain/groq";
import {ChatGoogle} from "@langchain/google";
import Groq from "groq-sdk";
import {env} from "@/lib/config/env";
import type {BaseChatModel} from "@langchain/core/language_models/chat_models";

export type TutorEffort="low"|"medium"|"high";
export type TutorModelCandidate={
  model:BaseChatModel;
  provider:"Groq"|"Gemini";
  modelId:string;
};

const GROQ_CHAT_FALLBACKS=[
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "minimaxai/minimax-m2.7",
  "meta-models/muse-spark-open"
];
const GEMINI_CHAT_FALLBACKS=[
  "gemini-4-flash",
  "gemini-3.8-flash",
  "gemini-4-pro",
  "gemini-3.8-pro"
];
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
      headers:{"x-goog-api-key":apiKey},cache:"no-store",signal:AbortSignal.timeout(3500)
    });
    if(!response.ok)return [];
    const data=await response.json() as {models?:Array<{name?:string;supportedGenerationMethods?:string[]}>};
    const ids=(data.models??[])
      .filter(model=>model.name&&model.supportedGenerationMethods?.includes("generateContent"))
      .map(model=>String(model.name).replace(/^models\//,""))
      .filter(name=>/flash|pro/i.test(name)&&!/embedding|image|audio|tts|live|transcribe/i.test(name));
    geminiCache={expiresAt:Date.now()+45_000,ids};
    return ids;
  }catch{return [];}
}

/** Discover models at runtime and interleave providers so a provider outage
 * can fail over to the other brain without cycling every model of one provider. */
export async function getAIEngineCandidates(thinking:boolean|TutorEffort=true):Promise<TutorModelCandidate[]>{
  const effort: "none"|TutorEffort=typeof thinking==="string"?thinking:thinking?"low":"none";
  const useThinking=effort!=="none";
  const groqApiKey=env.groqApiKey;
  const geminiApiKey=env.geminiApiKey;
  const groqPreferred=Array.from(new Set([env.groqModel,...GROQ_CHAT_FALLBACKS].filter(Boolean)));
  if(!useThinking)groqPreferred.sort((a,b)=>Number(/qwen3/i.test(b))-Number(/qwen3/i.test(a)));
  const geminiPreferred=Array.from(new Set([env.geminiChatModel,env.geminiDocumentModel,...GEMINI_CHAT_FALLBACKS].filter(Boolean)));
  let groqModels:string[]=[];
  let geminiModels:string[]=[];

  const [availableGroq,availableGemini]=await Promise.all([
    groqApiKey?availableGroqModels(groqApiKey):Promise.resolve([]),
    geminiApiKey?availableGeminiModels(geminiApiKey):Promise.resolve([])
  ]);
  if(groqApiKey){
    const compatible=availableGroq.filter(model=>!/(whisper|guard|embedding|speech|tts|audio|transcribe)/i.test(model));
    if(!useThinking)compatible.sort((a,b)=>Number(/qwen3/i.test(b))-Number(/qwen3/i.test(a)));
    groqModels=compatible.length
      ?[...groqPreferred.filter(model=>compatible.includes(model)),...compatible.filter(model=>!groqPreferred.includes(model))]
      :groqPreferred;
  }
  if(geminiApiKey){
    const compatible=availableGemini.filter(model=>!/(embedding|image|audio|tts|live|transcribe)/i.test(model));
    geminiModels=compatible.length
      ?[...geminiPreferred.filter(model=>compatible.includes(model)),...compatible.filter(model=>!geminiPreferred.includes(model))]
      :geminiPreferred;
  }

  const groqCandidates:TutorModelCandidate[]=groqModels.map(model=>({
    model:new ChatGroq({apiKey:groqApiKey,model,temperature:0.35,maxTokens:4096,timeout:12000,maxRetries:0,...(/qwen3/i.test(model)?{reasoningEffort:effort,reasoningFormat:"hidden" as const}:/gpt-oss|muse-spark/i.test(model)?{...(useThinking?{reasoningEffort:effort as "low"|"medium"|"high"}:{}),reasoningFormat:"hidden" as const}:{})}),
    provider:"Groq",modelId:model
  }));
  const geminiCandidates:TutorModelCandidate[]=geminiModels.map(model=>({
    model:new ChatGoogle({apiKey:geminiApiKey,model,temperature:0.35,maxOutputTokens:4096,maxRetries:0,...(/gemini-3/i.test(model)?{thinkingLevel:effort==="high"?"HIGH":effort==="medium"?"MEDIUM":effort==="low"?"LOW":"MINIMAL"}:/gemini-2\.5/i.test(model)?{thinkingBudget:effort==="high"?2048:effort==="medium"?1024:effort==="low"?512:0}:{})}),
    provider:"Gemini",modelId:model
  }));

  const interleaved:TutorModelCandidate[]=[];
  const total=Math.max(groqCandidates.length,geminiCandidates.length);
  for(let index=0;index<total;index++){
    if(groqCandidates[index])interleaved.push(groqCandidates[index]);
    if(geminiCandidates[index])interleaved.push(geminiCandidates[index]);
  }
  if(!interleaved.length)throw new Error("Set GROQ_API_KEY or GEMINI_API_KEY to enable at least one AI brain.");
  return interleaved;
}
