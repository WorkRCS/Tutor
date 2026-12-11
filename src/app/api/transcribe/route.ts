import {NextResponse} from "next/server";
import Groq from "groq-sdk";
import {env,requireEnv} from "@/lib/config/env";
import {logTutorError} from "@/lib/core/error-handler";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {recordTutorUsageEvent} from "@/lib/db/mongodb";

export const runtime="nodejs";
export const maxDuration=30;

const FALLBACK_TRANSCRIPTION_MODELS=["whisper-large-v3-turbo","whisper-large-v3"];
const MAX_AUDIO_BYTES=25*1024*1024;
let modelCache:{expiresAt:number;models:string[]}|null=null;

async function getTranscriptionModels(client:Groq):Promise<string[]>{
  if(modelCache&&modelCache.expiresAt>Date.now())return modelCache.models;
  try{
    const response=await client.models.list();
    const active=response.data.map(model=>model.id).filter(id=>/whisper/i.test(id));
    if(active.length){
      const ordered=active.sort((a,b)=>Number(/turbo/i.test(b))-Number(/turbo/i.test(a)));
      modelCache={expiresAt:Date.now()+60_000,models:ordered};
      return ordered;
    }
  }catch{}
  return FALLBACK_TRANSCRIPTION_MODELS;
}

export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const usageOwnerId=await getTutorBrowserScope();
    const apiKey=requireEnv(env.groqApiKey,"GROQ_API_KEY");
    const form=await request.formData();
    const audio=form.get("audio");
    if(!(audio instanceof File)||audio.size===0)return NextResponse.json({error:"Record some speech before transcribing."},{status:400});
    if(audio.size>MAX_AUDIO_BYTES)return NextResponse.json({error:"Audio recording is too large. Keep recordings under 25 MB."},{status:413});
    const allowed=["audio/webm","audio/ogg","audio/wav","audio/mp4","audio/mpeg","audio/mp3","audio/x-m4a"];
    if(!allowed.some(type=>audio.type.startsWith(type)))return NextResponse.json({error:"This audio format is not supported by Tutor."},{status:415});

    const client=new Groq({apiKey,timeout:25_000,maxRetries:0});
    const candidates=await getTranscriptionModels(client);
    const bytes=Buffer.from(await audio.arrayBuffer());
    let lastError:unknown;
    for(const model of candidates){
      let usageRecorded=false;
      const usageEventId=crypto.randomUUID();
      const recordAttempt=async(durationSeconds:number|null)=>{
        if(usageRecorded)return true;
        try{
          await recordTutorUsageEvent({id:usageEventId,ownerId:usageOwnerId,source:"transcription",provider:"Groq",model,status:"unreported",inputTokens:null,outputTokens:null,otherTokens:null,totalTokens:null,cachedInputTokens:null,billableUnits:null,billableUnit:null,durationSeconds});
          usageRecorded=true;return true;
        }catch(error){logTutorError(diagnosticId,"record transcription provider usage",error);return false;}
      };
      try{
        const file=new File([bytes],audio.name||"voice-note.webm",{type:audio.type});
        const result=await client.audio.transcriptions.create({file,model,response_format:"verbose_json"});
        const durationValue=(result as typeof result&{duration?:unknown}).duration;
        const durationSeconds=typeof durationValue==="number"&&Number.isFinite(durationValue)&&durationValue>=0?durationValue:null;
        const usageRecorded=await recordAttempt(durationSeconds);
        const text=result.text?.trim()??"";
        if(!text)return NextResponse.json({error:"Tutor could not detect speech in that recording."},{status:422});
        return NextResponse.json({
          text,
          language:"language" in result?String(result.language??"auto"):"auto",
          usageRecorded
        },{headers:{"Cache-Control":"no-store"}});
      }catch(error){
        lastError=error;
        await recordAttempt(null);
        const status=Number((error as {status?:number}|null)?.status??0);
        if(![400,404,408,409,429,500,502,503,504].includes(status))throw error;
      }
    }
    throw lastError??new Error("No compatible speech model is available.");
  }catch(error){
    logTutorError(diagnosticId,"audio transcription",error);
    return NextResponse.json({error:"Tutor could not transcribe this recording. Check the connection and try again.",diagnosticId},{status:503});
  }
}
