import {NextResponse} from "next/server";
import {appendConversationMessage,loadConversation} from "@/lib/db/mongodb";
import type {ChatAttachment,ChatMessage,ChatRole} from "@/lib/types";
import {logTutorError} from "@/lib/core/error-handler";

export const runtime="nodejs";

export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const body=await request.json() as {
      conversationId?:string;
      role?:ChatRole;
      content?:string;
      attachments?:ChatAttachment[];
      messageId?:string;
      incognito?:boolean;
    };
    if(body.incognito===true)return NextResponse.json({ok:true,saved:false},{headers:{"Cache-Control":"no-store"}});
    const conversationId=String(body.conversationId??"");
    const role=body.role;
    const content=String(body.content??"").trim();
    if(!/^[0-9a-f-]{36}$/i.test(conversationId))return NextResponse.json({error:"Invalid live conversation ID."},{status:400});
    if(role!=="user"&&role!=="assistant")return NextResponse.json({error:"Invalid conversation role."},{status:400});
    if(!content||content.length>12000)return NextResponse.json({error:"Transcript is empty or too long."},{status:400});
    const attachments=Array.isArray(body.attachments)?body.attachments.slice(0,3):undefined;
    const message:ChatMessage={
      id:typeof body.messageId==="string"&&body.messageId.length<80?body.messageId:crypto.randomUUID(),
      role,
      content,
      createdAt:new Date().toISOString(),
      ...(attachments?.length?{attachments}:{}),
    };
    const existing=await loadConversation(conversationId);
    const title=existing?.title||(role==="user"?content.slice(0,72):"Live conversation");
    await appendConversationMessage(conversationId,title,message);
    return NextResponse.json({ok:true,saved:true,conversationId,messageId:message.id},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    logTutorError(diagnosticId,"save Live transcript",error);
    return NextResponse.json({error:"Tutor could not save this transcript. Check the conversation settings.",diagnosticId},{status:503});
  }
}
