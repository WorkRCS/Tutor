import {NextResponse} from "next/server";
import {GoogleGenAI,Type} from "@google/genai";
import {env,requireEnv} from "@/lib/config/env";
import {logTutorError,safeTutorError} from "@/lib/core/error-handler";

export const runtime="nodejs";

type GeminiModelInfo={name?:string;supportedGenerationMethods?:string[]};
const LIVE_VOICES=["Zephyr","Puck","Charon","Kore","Fenrir","Leda","Orus","Aoede","Callirrhoe","Autonoe","Enceladus","Iapetus","Umbriel","Algieba","Despina","Erinome","Algenib","Rasalgethi","Laomedeia","Achernar","Alnilam","Schedar","Gacrux","Pulcherrima","Achird","Zubenelgenubi","Vindemiatrix","Sadachbia","Sadaltager","Sulafat"];
let cachedLiveModels:{expiresAt:number;models:string[]}|null=null;

async function listLiveModels(apiKey:string):Promise<string[]>{
  if(cachedLiveModels&&cachedLiveModels.expiresAt>Date.now())return cachedLiveModels.models;
  try{
    const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",{
      headers:{"x-goog-api-key":apiKey},cache:"no-store",signal:AbortSignal.timeout(3500)
    });
    if(!response.ok)return [];
    const data=await response.json() as {models?:GeminiModelInfo[]};
    const models=(data.models??[])
      .filter(model=>model.supportedGenerationMethods?.includes("bidiGenerateContent")&&model.name)
      .map(model=>String(model.name).replace(/^models\//,""))
      .filter(name=>/live/i.test(name)&&!/translate|transcribe/i.test(name));
    cachedLiveModels={expiresAt:Date.now()+45_000,models};
    return models;
  }catch{return [];}
}

function modelUnavailable(error:unknown){
  const status=Number((error as {status?:number;statusCode?:number}|null)?.status
    ??(error as {statusCode?:number}|null)?.statusCode??0);
  const message=error instanceof Error?error.message.toLowerCase():"";
  return [400,403,404,408,409,429,500,502,503,504].includes(status)
    ||/not found|not supported|not available|model.*(invalid|unsupported)|resource exhausted|rate.?limit|overloaded|temporarily unavailable/.test(message);
}

export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const apiKey=requireEnv(env.geminiApiKey,"GEMINI_API_KEY");
    const body=await request.json().catch(()=>({})) as {excludeModels?:unknown;voiceName?:unknown};
    const voiceName=typeof body.voiceName==="string"&&LIVE_VOICES.includes(body.voiceName)?body.voiceName:"Kore";
    const excluded=new Set(Array.isArray(body.excludeModels)?body.excludeModels.filter((item):item is string=>typeof item==="string"):[]);
    const preferred=[env.geminiLiveModel,"gemini-4-live","gemini-3.8-live"].filter(Boolean);
    const available=await listLiveModels(apiKey);
    const candidates=Array.from(new Set([
      ...preferred.filter(model=>!excluded.has(model)&&(!available.length||available.includes(model))),
      ...available.filter(model=>!excluded.has(model))
    ]));
    const fallbackCandidates=candidates.length?candidates:preferred.filter(model=>!excluded.has(model));
    if(!fallbackCandidates.length)return NextResponse.json({error:"No additional live voice model is available. Check the Gemini Live model access in your Google AI project."},{status:503});

    const ai=new GoogleGenAI({apiKey,httpOptions:{apiVersion:"v1beta"}});
    let lastError:unknown;
    for(const [index,model] of fallbackCandidates.entries()){
      try{
        const token=await ai.authTokens.create({
          config:{
            uses:1,
            expireTime:new Date(Date.now()+5*60*1000).toISOString(),
            newSessionExpireTime:new Date(Date.now()+60*1000).toISOString(),
            liveConnectConstraints:{
              model,
              config:{
                inputAudioTranscription:{},
                outputAudioTranscription:{},
                speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName}}},
                systemInstruction:"You are Tutor. Detect the language the person is currently using and reply in that same language and writing system. Do not switch languages unless requested. Keep answers concise by default, but expand when requested. Use web_search only for current facts or external verification. If the user shares files or a screen, analyse the supplied content and state uncertainty clearly.",
                tools:[{functionDeclarations:[{
                  name:"web_search",
                  description:"Search the public web for recent facts, external verification, and source-backed answers. Call only when live web information is necessary.",
                  parameters:{type:Type.OBJECT,properties:{query:{type:Type.STRING,description:"A concise search query"}},required:["query"]}
                }]}]
              }
            }
          }
        });
        cachedLiveModels={expiresAt:Date.now()+45_000,models:[model,...fallbackCandidates.filter(item=>item!==model)]};
        return NextResponse.json({token:token.name,model,fallback:index>0,voiceName});
      }catch(error){
        lastError=error;
        logTutorError(diagnosticId,"Live voice model "+model,error);
        if(!modelUnavailable(error))break;
      }
    }
    throw lastError??new Error("No available Gemini Live model accepted the session.");
  }catch(error){
    logTutorError(diagnosticId,"Live voice",error);
    return NextResponse.json({error:safeTutorError(error,"Live voice",diagnosticId),diagnosticId},{status:503});
  }
}
