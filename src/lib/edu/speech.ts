import "server-only";

import {createHash} from "node:crypto";
import {cached} from "@/lib/core/cache-engine";
import {readModelTokenUsage} from "@/lib/core/token-usage";
import {recordModelUsageEvent} from "@/lib/server/usage-tracking";
import {env,requireEnv} from "@/lib/config/env";

export type EduSpeechAudio={audio:string;mimeType:string};
function normalizeAudio(data:string,mimeType:string){
  const normalizedType=mimeType.toLowerCase();
  if(!normalizedType.startsWith("audio/l16")&&!normalizedType.startsWith("audio/pcm"))return {audio:data,mimeType:mimeType||"audio/wav"};
  const raw=Buffer.from(data,"base64");
  const ratePart=normalizedType.split(";").map(part=>part.trim()).find(part=>part.startsWith("rate="));
  const rate=Math.max(8000,Math.min(96000,Number(ratePart?.slice(5)??24000)||24000));
  const wav=Buffer.alloc(44+raw.length);
  wav.write("RIFF",0);wav.writeUInt32LE(36+raw.length,4);wav.write("WAVE",8);
  wav.write("fmt ",12);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write("data",36);wav.writeUInt32LE(raw.length,40);raw.copy(wav,44);
  return {audio:wav.toString("base64"),mimeType:"audio/wav"};
}

function cacheKey(ownerId:string,text:string,voice:string,model:string){
  const digest=createHash("sha256").update(text.normalize("NFC").trim()).digest("hex");
  return "tutor:edu:tts:"+ownerId+":"+model+":"+voice+":"+digest;
}

/** Generate one short narration segment; Redis + in-process caching prevent repeat TTS charges. */
export async function synthesizeEduSpeech(text:string,ownerId:string):Promise<EduSpeechAudio>{
  const normalized=text.replace(/\s+/g," ").trim().slice(0,700);
  if(!normalized)throw new Error("Narration text is empty.");
  const apiKey=requireEnv(env.geminiApiKey,"GEMINI_API_KEY");
  const model=env.geminiTtsModel||"gemini-3.8-flash-lite-tts";
  const voice="Kore";
  return cached(cacheKey(ownerId,normalized,voice,model),24*60*60,async()=>{
    const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent",{
      method:"POST",
      headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
      body:JSON.stringify({
        contents:[{role:"user",parts:[{text:normalized,speechMetadata:{style:"A patient, warm, natural classroom teacher. Explain clearly and gently, with measured pacing and accurate pronunciation. Automatically speak the language and script used in the provided text. Read mathematical and scientific notation naturally rather than announcing punctuation."}}]}],
        generationConfig:{
          responseModalities:["AUDIO"],
          speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}
        }
      }),
      cache:"no-store",
      signal:AbortSignal.timeout(45_000)
    });
    const payload=await response.json().catch(()=>({})) as {
      candidates?:Array<{content?:{parts?:Array<{inlineData?:{data?:string;mimeType?:string}}>} }>;
      usageMetadata?:Record<string,unknown>;
      error?:{message?:string};
    };
    if(!response.ok)throw new Error(payload.error?.message||"The teacher voice service could not generate audio.");
    const part=payload.candidates?.[0]?.content?.parts?.find(item=>item.inlineData?.data);
    if(!part?.inlineData?.data)throw new Error("The teacher voice service returned no audio.");
    await recordModelUsageEvent({
      ownerId,source:"edu",provider:"Gemini",model,
      usage:readModelTokenUsage({
        usage_metadata:payload.usageMetadata,
        response_metadata:{usageMetadata:payload.usageMetadata}
      })
    });
    return normalizeAudio(part.inlineData.data,part.inlineData.mimeType||"audio/wav");
  });
}
