import {NextResponse} from "next/server";
import {synthesizeEduSpeech} from "@/lib/edu/speech";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {logTutorError} from "@/lib/core/error-handler";

export const runtime="nodejs";
export const maxDuration=60;

export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const body=await request.json().catch(()=>({})) as {text?:unknown};
    const text=typeof body.text==="string"?body.text.trim():"";
    if(text.length<1||text.length>700)return NextResponse.json({error:"Narration must be between 1 and 700 characters."},{status:400});
    const ownerId=await getTutorBrowserScope();
    const audio=await synthesizeEduSpeech(text,ownerId);
    return NextResponse.json(audio,{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){
    logTutorError(diagnosticId,"Tutor Edu speech synthesis",error);
    return NextResponse.json({error:"Tutor Edu could not create the teacher voice. Please try again.",diagnosticId},{status:503});
  }
}
