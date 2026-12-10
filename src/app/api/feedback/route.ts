import {NextResponse} from "next/server";
import {getDatabase} from "@/lib/db/mongodb";
import {logTutorError} from "@/lib/core/error-handler";

export const runtime="nodejs";

export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const body=await request.json() as {conversationId?:string;messageId?:string;rating?:unknown};
    const conversationId=String(body.conversationId??"");
    const messageId=String(body.messageId??"");
    const rating=body.rating;
    if(!/^[0-9a-f-]{36}$/i.test(conversationId)||!messageId||messageId.length>80||!(rating==="up"||rating==="down"||rating===null)){
      return NextResponse.json({error:"Invalid response feedback."},{status:400});
    }
    const collection=(await getDatabase()).collection("message_feedback");
    if(rating===null)await collection.deleteOne({conversationId,messageId});
    else await collection.updateOne({conversationId,messageId},{$set:{conversationId,messageId,rating,updatedAt:new Date()}},{upsert:true});
    return NextResponse.json({ok:true});
  }catch(error){
    logTutorError(diagnosticId,"save feedback",error);
    return NextResponse.json({error:"Feedback could not be saved.",diagnosticId},{status:503});
  }
}
