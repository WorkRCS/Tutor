import {NextResponse} from "next/server";
import {analyseUpload} from "@/lib/core/vision-engine";

export const runtime="nodejs";
export const maxDuration=60;

export async function POST(request:Request){
  try{
    const form=await request.formData();
    const file=form.get("file");
    const instruction=String(form.get("instruction")??"").slice(0,2000);
    if(!(file instanceof File)||file.size===0)return NextResponse.json({error:"Choose an image or document first."},{status:400});
    const attachment=await analyseUpload(file,instruction);
    return NextResponse.json({attachment});
  }catch{
    return NextResponse.json({error:"Tutor could not analyse this file. Check the format and try again."},{status:503});
  }
}
