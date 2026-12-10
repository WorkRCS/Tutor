import {NextResponse} from "next/server";
import {GoogleGenAI} from "@google/genai";
import {env,requireEnv} from "@/lib/config/env";
export const runtime="nodejs";
export async function POST(){
  try{
    const ai=new GoogleGenAI({
      apiKey:requireEnv(env.geminiApiKey,"GEMINI_API_KEY"),
      httpOptions:{apiVersion:"v1alpha"}
    });
    const model=requireEnv(env.geminiLiveModel,"GEMINI_LIVE_MODEL");
    const token=await ai.tokens.create({
      uses:1,
      expireTime:new Date(Date.now()+5*60*1000).toISOString(),
      newSessionExpireTime:new Date(Date.now()+60*1000).toISOString(),
      LiveEphemeralParameters:{
        model,
        config:{
          responseModalities:["AUDIO"],
          inputAudioTranscription:{},
          outputAudioTranscription:{},
          systemInstruction:"You are Tutor, a warm, concise and helpful voice assistant. Speak naturally and answer in the language used by the person."
        }
      }
    });
    return NextResponse.json({token:token.name,model});
  }catch(error){
    const message=error instanceof Error?error.message:"Live session could not be created.";
    return NextResponse.json({error:message},{status:500});
  }
}