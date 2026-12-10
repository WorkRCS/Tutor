import {NextResponse} from "next/server";
import Groq from "groq-sdk";
import {env,requireEnv} from "@/lib/config/env";

export const runtime="nodejs";
export const maxDuration=30;

const TRANSCRIPTION_MODELS=["whisper-large-v3-turbo","whisper-large-v3"];
const MAX_AUDIO_BYTES=25*1024*1024;

export async function POST(request:Request){
  try{
    const apiKey=requireEnv(env.groqApiKey,"GROQ_API_KEY");
    const form=await request.formData();
    const audio=form.get("audio");
    if(!(audio instanceof File)||audio.size===0)return NextResponse.json({error:"Record some speech before transcribing."},{status:400});
    if(audio.size>MAX_AUDIO_BYTES)return NextResponse.json({error:"Audio recording is too large. Keep recordings under 25 MB."},{status:413});
    const allowed=["audio/webm","audio/ogg","audio/wav","audio/mp4","audio/mpeg","audio/mp3","audio/x-m4a"];
    if(!allowed.some(type=>audio.type.startsWith(type)))return NextResponse.json({error:"This audio format is not supported by the transcription service."},{status:415});

    const client=new Groq({apiKey,timeout:25000,maxRetries:0});
    let candidates=TRANSCRIPTION_MODELS;
    try{
      const models=await client.models.list();
      const ids=new Set(models.data.map(model=>model.id));
      const discovered=TRANSCRIPTION_MODELS.filter(model=>ids.has(model));
      if(discovered.length)candidates=discovered;
    }catch{}
    const bytes=Buffer.from(await audio.arrayBuffer());
    let lastError:unknown;
    for(const model of candidates){
      try{
        const file=new File([bytes],audio.name||"voice-note.webm",{type:audio.type});
        const result=await client.audio.transcriptions.create({
          file,
          model,
          response_format:"verbose_json"
        });
        const text=result.text?.trim()??"";
        if(!text)throw new Error("No speech could be detected in this recording.");
        return NextResponse.json({
          text,
          language:"language" in result?String(result.language??"auto"):"auto",
          model
        });
      }catch(error){
        lastError=error;
        const status=Number((error as {status?:number}|null)?.status??0);
        if(![400,404,408,409,429,500,502,503,504].includes(status))throw error;
      }
    }
    throw lastError??new Error("No transcription model is currently available.");
  }catch(error){
    const message=error instanceof Error?error.message:"Voice transcription failed.";
    return NextResponse.json({error:message},{status:503});
  }
}
