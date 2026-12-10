import {NextResponse} from "next/server";
import {deleteConversation,loadConversation} from "@/lib/db/mongodb";
import {logTutorError} from "@/lib/core/error-handler";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const {id}=await context.params;
    const conversation=await loadConversation(id);
    if(!conversation)return NextResponse.json({error:"Conversation not found."},{status:404});
    return NextResponse.json(conversation,{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    logTutorError(diagnosticId,"load conversation",error);
    return NextResponse.json({error:"Conversation history is unavailable.",diagnosticId},{status:503});
  }
}
export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const {id}=await context.params;
    const result=await deleteConversation(id);
    if(!result.deletedCount)return NextResponse.json({error:"Conversation not found."},{status:404});
    return NextResponse.json({deleted:true});
  }catch(error){
    logTutorError(diagnosticId,"delete conversation",error);
    return NextResponse.json({error:"Conversation could not be deleted.",diagnosticId},{status:503});
  }
}
