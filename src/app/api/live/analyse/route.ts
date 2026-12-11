import {NextResponse} from "next/server";
import {analyseUpload} from "@/lib/core/vision-engine";
import {logTutorError} from "@/lib/core/error-handler";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {recordTutorUsage} from "@/lib/db/mongodb";

export const runtime="nodejs";
export const maxDuration=60;

export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const form=await request.formData();
    const file=form.get("file");
    const instruction=String(form.get("instruction")??"").slice(0,2000);
    if(!(file instanceof File)||file.size===0)return NextResponse.json({error:"Choose an image or document first."},{status:400});
    const ownerId=await getTutorBrowserScope();
    const attachment=await analyseUpload(file,instruction,async usage=>{
      await recordTutorUsage({id:crypto.randomUUID(),ownerId,source:"live",provider:usage.provider,model:usage.model,status:usage.status,inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,otherTokens:usage.otherTokens,totalTokens:usage.totalTokens,occurredAt:new Date()});
    });
    return NextResponse.json({attachment});
  }catch(error){
    logTutorError(diagnosticId,"Live file analysis",error);
    return NextResponse.json({error:"Tutor could not analyse this file. Check the format and try again.",diagnosticId},{status:503});
  }
}
