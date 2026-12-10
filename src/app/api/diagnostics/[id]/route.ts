import {NextResponse} from "next/server";
import {loadTutorDiagnostic} from "@/lib/db/mongodb";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params;
 if(!/^[a-f0-9]{8}$/i.test(id))return NextResponse.json({error:"Invalid diagnostic ID."},{status:400});
 try{const item=await loadTutorDiagnostic(id);if(!item)return NextResponse.json({error:"Diagnostic not found. Older diagnostics were written only to runtime logs and may have expired."},{status:404});return NextResponse.json(item,{headers:{"Cache-Control":"no-store"}});}
 catch{return NextResponse.json({error:"Diagnostic details are temporarily unavailable."},{status:503});}
}
