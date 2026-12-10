import {NextResponse} from "next/server";
import {readGeneratedImage} from "@/lib/db/mongodb";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  try{
    const {id}=await context.params;
    const image=await readGeneratedImage(id);
    if(!image)return NextResponse.json({error:"Image not found."},{status:404});
    return new Response(new Uint8Array(image.bytes),{headers:{"Content-Type":image.contentType,"Content-Length":String(image.bytes.length),"Cache-Control":"private, max-age=31536000, immutable","Content-Disposition":'inline; filename="'+image.filename.replace(/[^a-zA-Z0-9._-]/g,"_")+'"',"X-Content-Type-Options":"nosniff"}});
  }catch{return NextResponse.json({error:"Image could not be loaded."},{status:503});}
}
