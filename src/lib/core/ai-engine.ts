import "server-only";
import {ChatGroq} from "@langchain/groq";
import Groq from "groq-sdk";
import {env,requireEnv} from "@/lib/config/env";

const CHAT_FALLBACK_MODELS=[
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "minimaxai/minimax-m2.7",
  "meta-models/muse-spark-open"
];
let modelCache:{expiresAt:number;ids:string[]}|null=null;

async function availableChatModels(apiKey:string):Promise<string[]>{
  if(modelCache&&modelCache.expiresAt>Date.now())return modelCache.ids;
  try{
    const client=new Groq({apiKey,timeout:4500});
    const response=await client.models.list();
    const ids=response.data.map(model=>model.id);
    modelCache={expiresAt:Date.now()+45_000,ids};
    return ids;
  }catch{return [];}
}

/** Return active, tool-capable Groq models in the user's preferred order. */
export async function getAIEngineCandidates(){
  const apiKey=requireEnv(env.groqApiKey,"GROQ_API_KEY");
  const active=await availableChatModels(apiKey);
  const preferred=Array.from(new Set([env.groqModel,...CHAT_FALLBACK_MODELS]));
  const candidates=active.length?preferred.filter(model=>active.includes(model)):preferred;
  if(!candidates.length)throw new Error("No supported Groq chat model is currently available.");
  return candidates.map(model=>new ChatGroq({
    apiKey,
    model,
    temperature:0.35,
    maxTokens:4096,
    timeout:12_000
  }));
}
