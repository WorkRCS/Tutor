import {NextResponse} from "next/server";
import {loadGeneratedImage} from "@/lib/db/mongodb";
import {logTutorError} from "@/lib/core/error-handler";

export const runtime="nodejs";

function safeDownloadName(name:string){
  return name.replace(/[^a-zA-Z0-9._-]/g,"-").slice(0,100)||"Tutor-image.png";
}

export async function GET(request:Request,context:{params:Promise<{id:string}>}){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const {id}=await context.params;
    if(!/^[0-9a-f-]{36}$/i.test(id))return NextResponse.json({error:"Image not found."},{status:404});
    const stored=await loadGeneratedImage(id);
    if(!stored)return NextResponse.json({error:"Image not found in Tutor history."},{status:404});
    const download=new URL(request.url).searchParams.get("download")==="1";
    const disposition=download?"attachment":"inline";
    return new Response(new Uint8Array(stored.buffer),{
      headers:{
        "Content-Type":stored.image.mimeType,
        "Content-Length":String(stored.buffer.byteLength),
        "Content-Disposition":disposition+'; filename="'+safeDownloadName(stored.image.filename)+'"',
        "Cache-Control":"private, max-age=31536000, immutable",
        "X-Content-Type-Options":"nosniff"
      }
    });
  }catch(error){
    logTutorError(diagnosticId,"load generated image",error);
    return NextResponse.json({error:"This image could not be loaded from Tutor history.",diagnosticId},{status:503});
  }
}
