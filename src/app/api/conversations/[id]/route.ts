import {NextResponse} from "next/server";
import {loadConversation} from "@/lib/db/mongodb";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  try{
    const {id}=await context.params;
    const conversation=await loadConversation(id);
    if(!conversation)return NextResponse.json({error:"Conversation not found."},{status:404});
    return NextResponse.json(conversation);
  }catch{
    return NextResponse.json({error:"Conversation history is unavailable."},{status:503});
  }
}