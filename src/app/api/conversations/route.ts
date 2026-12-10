import {NextResponse} from "next/server";
import {listConversations} from "@/lib/db/mongodb";
export const runtime="nodejs";
export async function GET(){
  try{
    const items=await listConversations();
    return NextResponse.json(items.map(item=>({id:item.id,title:item.title,updatedAt:item.updatedAt})));
  }catch{
    return NextResponse.json({error:"Conversation history is unavailable. Check your database configuration."},{status:503});
  }
}