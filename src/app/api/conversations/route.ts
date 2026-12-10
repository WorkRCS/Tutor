import {NextResponse} from "next/server";
import {listConversations} from "@/lib/db/mongodb";
import {logTutorError} from "@/lib/core/error-handler";
export const runtime="nodejs";
export async function GET(){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const items=await listConversations();
    return NextResponse.json(items.map(item=>({id:item.id,title:item.title,updatedAt:item.updatedAt})),{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    logTutorError(diagnosticId,"list conversations",error);
    return NextResponse.json({error:"Conversation history is unavailable. Check your database configuration.",diagnosticId},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}