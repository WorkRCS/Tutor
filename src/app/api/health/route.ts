import {NextResponse} from "next/server";
import Groq from "groq-sdk";
import {env} from "@/lib/config/env";
import {getDatabase} from "@/lib/db/mongodb";
import {getRedisClient} from "@/lib/core/cache-engine";

export const runtime="nodejs";
export const dynamic="force-dynamic";

type Check={id:string;label:string;status:"connected"|"missing"|"error"|"optional";message:string};
type GeminiModel={name?:string;supportedGenerationMethods?:string[]};

function missing(id:string,label:string):Check{
  return {id,label,status:"missing",message:"This feature is not configured on the Tutor server. Check the server-side environment settings."};
}
function connectionMessage(error:unknown):string{
  const status=Number((error as {status?:number;statusCode?:number}|null)?.status
    ??(error as {statusCode?:number}|null)?.statusCode??0);
  const message=error instanceof Error?error.message.toLowerCase():"";
  if(status===401||status===403||/unauthorized|invalid api key|permission denied/.test(message))return "Tutor could not authenticate this connection. Check the server-side settings.";
  if(status===404||/not found|not_found|model.*does not exist/.test(message))return "A compatible Tutor capability is not currently available.";
  if(status===429||/quota|rate.?limit|resource exhausted/.test(message))return "The current service quota or request limit has been reached.";
  if(/timeout|enotfound|econnrefused|fetch failed|network/.test(message))return "Tutor could not reach this connection. Check network availability.";
  return "Tutor could not verify this connection. Check the server log for diagnostics.";
}

async function checkAi():Promise<Check>{
  if(!env.groqApiKey&&!env.geminiApiKey)return missing("ai","AI responses");
  const checks:Promise<boolean>[]=[];
  if(env.groqApiKey){
    checks.push((async()=>{
      const response=await new Groq({apiKey:env.groqApiKey,timeout:6000}).models.list();
      return response.data.some(model=>!/(whisper|guard|embedding|speech|tts|audio|transcribe)/i.test(model.id));
    })());
  }
  if(env.geminiApiKey){
    checks.push((async()=>{
      const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",{
        headers:{"x-goog-api-key":env.geminiApiKey},cache:"no-store",signal:AbortSignal.timeout(6000)
      });
      if(!response.ok)throw Object.assign(new Error("Connection check failed"),{status:response.status});
      const data=await response.json() as {models?:GeminiModel[]};
      return (data.models??[]).some(model=>model.supportedGenerationMethods?.includes("generateContent"));
    })());
  }
  const outcomes=await Promise.allSettled(checks);
  const available=outcomes.filter((item):item is PromiseFulfilledResult<boolean>=>item.status==="fulfilled").map(item=>item.value);
  if(available.some(Boolean)){
    return {id:"ai",label:"AI responses",status:"connected",message:"At least one compatible response engine is available. Automatic fallback is enabled."};
  }
  if(available.length){
    return {id:"ai",label:"AI responses",status:"error",message:"No compatible response engine is currently available."};
  }
  return {id:"ai",label:"AI responses",status:"error",message:"Tutor could not verify its response connection. Check the server-side settings."};
}

async function checkTavily():Promise<Check>{
  // A Settings health check must not spend a billable web-search credit.
  // Reachability is verified only when a real user request needs web access.
  return env.tavilyApiKey
    ?{id:"web",label:"Web access",status:"connected",message:"Web access is configured. Connectivity is checked only when a request actually needs web information."}
    :missing("web","Web access");
}

let geminiModelsCache:{expiresAt:number;models:GeminiModel[]}|null=null;
async function listGeminiModels():Promise<GeminiModel[]>{
  if(geminiModelsCache&&geminiModelsCache.expiresAt>Date.now())return geminiModelsCache.models;
  const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",{
    headers:{"x-goog-api-key":env.geminiApiKey},cache:"no-store",signal:AbortSignal.timeout(7000)
  });
  if(!response.ok)throw Object.assign(new Error("Capability check failed"),{status:response.status});
  const data=await response.json() as {models?:GeminiModel[]};
  const models=data.models??[];
  geminiModelsCache={expiresAt:Date.now()+45_000,models};
  return models;
}

async function checkGeminiCapability(id:string,label:string,method:"bidiGenerateContent"|"generateContent",requiredModel?:string):Promise<Check>{
  if(!env.geminiApiKey)return missing(id,label);
  try{
    const models=await listGeminiModels();
    const selected=models.some(model=>
      model.supportedGenerationMethods?.includes(method)
      &&(!requiredModel||model.name?.replace(/^models\\//,"")===requiredModel)
    );
    return selected
      ?{id,label,status:"connected",message:requiredModel?"The default live voice model is listed for this account. Start a conversation to verify a session.":"A compatible Tutor document and image analysis capability is listed for this account."}
      :{id,label,status:"error",message:"The required Tutor capability is not listed for the configured account."};
  }catch(error){return {id,label,status:"error",message:connectionMessage(error)};}
}

async function checkMongo():Promise<Check>{
  if(!env.mongodbUri)return missing("history","Saved conversations");
  try{await(await getDatabase()).command({ping:1});return {id:"history",label:"Saved conversations",status:"connected",message:"Conversation storage responded successfully."};}
  catch(error){return {id:"history",label:"Saved conversations",status:"error",message:connectionMessage(error)};}
}
async function checkRedis():Promise<Check>{
  const client=getRedisClient();
  if(!client)return {id:"cache",label:"Response cache",status:"optional",message:"Optional shared caching is not configured. Tutor can still answer and web access remains available."};
  try{await client.ping();return {id:"cache",label:"Response cache",status:"connected",message:"Shared response caching is available."};}
  catch(error){return {id:"cache",label:"Response cache",status:"error",message:connectionMessage(error)};}
}

export async function GET(){
  const services=await Promise.all([
    checkAi(),
    checkTavily(),
    checkGeminiCapability("live","Live voice","bidiGenerateContent","gemini-3.8-live"),
    checkGeminiCapability("documents","Document and image understanding","generateContent"),
    checkMongo(),
    checkRedis(),
    Promise.resolve(env.cloudflareAccountId&&env.cloudflareApiToken?{id:"images",label:"Image generation",status:"connected" as const,message:"Image generation is configured. Availability is verified when an image is created."}:{id:"images",label:"Image generation",status:"missing" as const,message:"Image generation needs to be configured in the server environment."})
  ]);
  const required=services.filter(item=>item.status!=="optional");
  const ready=required.every(item=>item.status==="connected");
  return NextResponse.json({ready,checkedAt:new Date().toISOString(),services},{headers:{"Cache-Control":"no-store"}});
}
