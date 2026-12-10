import {NextResponse} from "next/server";
import Groq from "groq-sdk";
import {tavily} from "@tavily/core";
import {env} from "@/lib/config/env";
import {getDatabase} from "@/lib/db/mongodb";
import {getRedisClient} from "@/lib/core/cache-engine";

export const runtime="nodejs";
export const dynamic="force-dynamic";

type Check={id:string;label:string;status:"connected"|"missing"|"error"|"optional";message:string};
type GeminiModel={name?:string;supportedGenerationMethods?:string[]};

function missing(id:string,label:string,variable:string):Check{
  return {id,label,status:"missing",message:"Add "+variable+" to .env.local, save, then restart npm run dev."};
}
function providerMessage(error:unknown,label:string):string{
  const status=Number((error as {status?:number;statusCode?:number}|null)?.status
    ??(error as {statusCode?:number}|null)?.statusCode??0);
  const message=error instanceof Error?error.message.toLowerCase():"";
  if(status===401||status===403||/unauthorized|invalid api key|permission denied/.test(message))return label+" rejected the credential. Recheck the corresponding key in .env.local.";
  if(status===404||/not found|not_found|model.*does not exist/.test(message))return label+" could not find a configured model or resource. Check model access in .env.local.";
  if(status===429||/quota|rate.?limit|resource exhausted/.test(message))return label+" is reachable, but its current quota or rate limit was reached.";
  if(/timeout|enotfound|econnrefused|fetch failed|network/.test(message))return label+" could not be reached. Check your internet connection and provider status.";
  return label+" connection could not be verified. Check the PowerShell server log for details.";
}

async function checkGroq():Promise<Check>{
  if(!env.groqApiKey)return missing("groq","AI models + image vision","GROQ_API_KEY");
  try{
    const client=new Groq({apiKey:env.groqApiKey,timeout:8000});
    const response=await client.models.list();
    const available=new Set(response.data.map(item=>item.id));
    const chatCandidates=[env.groqModel,"openai/gpt-oss-120b","openai/gpt-oss-20b","qwen/qwen3.8-27b","minimaxai/minimax-m2.7","meta-models/muse-spark-open"];
    const visionCandidates=[env.groqVisionModel,"qwen/qwen3.8-27b","meta-models/muse-spark-open",...Array.from(available).filter(model=>/^qwen\/qwen3\.\d+-\d+b$/i.test(model)||/muse-spark|vision|llava|pixtral/i.test(model))].filter(Boolean);
    const compatible=Array.from(available).filter(model=>!/(whisper|guard|embedding|speech|tts|audio|transcribe)/i.test(model));
    const chat=chatCandidates.find(model=>model&&available.has(model))??compatible[0];
    const vision=visionCandidates.find(model=>available.has(model));
    if(!chat)return {id:"groq",label:"AI models + image vision",status:"error",message:"Groq accepted the key but no supported chat model is currently available."};
    if(!vision&&!env.geminiApiKey)return {id:"groq",label:"AI models + image vision",status:"error",message:"Chat model "+chat+" is available, but no Groq vision model or Gemini image fallback is configured."};
    return {
      id:"groq",label:"AI models + image vision",status:"connected",
      message:"Chat fallback ready: "+chat+". "+(vision?"Image fallback ready: "+vision+".":"Images will use the Gemini vision fallback.")
    };
  }catch(error){return {id:"groq",label:"AI models + image vision",status:"error",message:providerMessage(error,"Groq")};}
}

async function checkTavily():Promise<Check>{
  if(!env.tavilyApiKey)return missing("tavily","Web search","TAVILY_API_KEY");
  try{
    await tavily({apiKey:env.tavilyApiKey}).search("Tutor web search connectivity check",{searchDepth:"basic",maxResults:1});
    return {id:"tavily",label:"Web search",status:"connected",message:"Search API accepted the key and returned successfully."};
  }catch(error){return {id:"tavily",label:"Web search",status:"error",message:providerMessage(error,"Web search")};}
}

let geminiModelsCache:{expiresAt:number;models:GeminiModel[]}|null=null;

async function listGeminiModels():Promise<GeminiModel[]>{
  if(geminiModelsCache&&geminiModelsCache.expiresAt>Date.now())return geminiModelsCache.models;
  const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",{
    headers:{"x-goog-api-key":env.geminiApiKey},cache:"no-store",signal:AbortSignal.timeout(8000)
  });
  if(!response.ok){
    const body=await response.json().catch(()=>({})) as {error?:{message?:string}};
    const error=Object.assign(new Error(body.error?.message||"Gemini model list failed"),{status:response.status});
    throw error;
  }
  const data=await response.json() as {models?:GeminiModel[]};
  const models=data.models??[];
  geminiModelsCache={expiresAt:Date.now()+45_000,models};
  return models;
}

async function checkGeminiCapability(preferred:string,id:string,label:string,method:"bidiGenerateContent"|"generateContent"):Promise<Check>{
  if(!env.geminiApiKey)return missing(id,label,"GEMINI_API_KEY");
  try{
    const models=await listGeminiModels();
    const available=models.filter(model=>model.name&&model.supportedGenerationMethods?.includes(method))
      .map(model=>String(model.name).replace(/^models\//,""));
    const ordered=Array.from(new Set([preferred,...(method==="bidiGenerateContent"?["gemini-4-live","gemini-3.8-live"]:["gemini-4-flash","gemini-3.8-flash"])].filter(Boolean)));
    const selected=ordered.find(model=>available.includes(model))??(method==="bidiGenerateContent"
      ?available.find(model=>!/translate|transcribe/i.test(model))
      :available.find(model=>!/embedding|image|audio|tts|live|transcribe/i.test(model)));
    if(!selected)return {id,label,status:"error",message:"Gemini key is accepted, but no model with "+method+" capability is currently listed."};
    return {id,label,status:"connected",message:"Automatic model selection is ready: "+selected+"."};
  }catch(error){return {id,label,status:"error",message:providerMessage(error,"Gemini")};}
}

async function checkMongo():Promise<Check>{
  if(!env.mongodbUri)return missing("mongodb","Conversation history","MONGODB_URI");
  try{await(await getDatabase()).command({ping:1});return {id:"mongodb",label:"Conversation history",status:"connected",message:"MongoDB responded to ping."};}
  catch(error){return {id:"mongodb",label:"Conversation history",status:"error",message:providerMessage(error,"MongoDB")};}
}
async function checkRedis():Promise<Check>{
  const client=getRedisClient();
  if(!client)return {id:"redis",label:"Search cache",status:"optional",message:"Upstash Redis is not configured. Search still works without caching."};
  try{await client.ping();return {id:"redis",label:"Search cache",status:"connected",message:"Upstash Redis responded to ping."};}
  catch(error){return {id:"redis",label:"Search cache",status:"error",message:providerMessage(error,"Upstash Redis")};}
}

export async function GET(){
  const services=await Promise.all([
    checkGroq(),
    checkTavily(),
    checkGeminiCapability(env.geminiLiveModel,"gemini-live","Live voice","bidiGenerateContent"),
    checkGeminiCapability(env.geminiChatModel,"gemini-chat","Gemini chat fallback","generateContent"),
    checkGeminiCapability(env.geminiDocumentModel,"gemini-docs","Scanned PDF + image fallback","generateContent"),
    checkMongo(),
    checkRedis()
  ]);
  const required=services.filter(item=>item.status!=="optional");
  const ready=required.every(item=>item.status==="connected");
  return NextResponse.json({ready,checkedAt:new Date().toISOString(),services},{headers:{"Cache-Control":"no-store"}});
}
