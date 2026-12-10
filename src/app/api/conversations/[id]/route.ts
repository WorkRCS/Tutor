import {NextResponse} from "next/server";
import {deleteConversation,loadConversation} from "@/lib/db/mongodb";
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
export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
  try{
    const {id}=await context.params;
    const result=await deleteConversation(id);
    if(!result.deletedCount)return NextResponse.json({error:"Conversation not found."},{status:404});
    return NextResponse.json({deleted:true});
  }catch{
    return NextResponse.json({error:"Conversation could not be deleted."},{status:503});
  }
}
