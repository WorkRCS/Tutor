import {NextResponse} from "next/server";
import {deleteConversation,loadConversation,truncateConversationFromMessage} from "@/lib/db/mongodb";
import {logTutorError} from "@/lib/core/error-handler";

export const runtime="nodejs";

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const {id}=await context.params;
    const lesson=await loadConversation(id,"edu");
    if(!lesson)return NextResponse.json({error:"Tutor Edu lesson not found."},{status:404});
    return NextResponse.json(lesson,{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    logTutorError(diagnosticId,"load Tutor Edu lesson",error);
    return NextResponse.json({error:"Tutor Edu lesson could not be loaded.",diagnosticId},{status:503});
  }
}

export async function PATCH(request:Request,context:{params:Promise<{id:string}>}){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const {id}=await context.params;
    const body=await request.json().catch(()=>({})) as {fromMessageId?:unknown};
    const messageId=typeof body.fromMessageId==="string"?body.fromMessageId.trim():"";
    if(!messageId||messageId.length>128)return NextResponse.json({error:"Choose a valid lesson message."},{status:400});
    const updated=await truncateConversationFromMessage(id,messageId,"edu");
    if(!updated)return NextResponse.json({error:"That lesson message is no longer available."},{status:404});
    return NextResponse.json({updated:true},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    logTutorError(diagnosticId,"edit Tutor Edu lesson",error);
    return NextResponse.json({error:"The lesson could not be edited.",diagnosticId},{status:503});
  }
}

export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const {id}=await context.params;
    const result=await deleteConversation(id,"edu");
    if(!result.deletedCount)return NextResponse.json({error:"Tutor Edu lesson not found."},{status:404});
    return NextResponse.json({deleted:true});
  }catch(error){
    logTutorError(diagnosticId,"delete Tutor Edu lesson",error);
    return NextResponse.json({error:"Tutor Edu lesson could not be deleted.",diagnosticId},{status:503});
  }
}
