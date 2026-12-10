import {NextResponse} from "next/server";
import {getDatabase} from "@/lib/db/mongodb";

export const runtime="nodejs";

export async function POST(request:Request){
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
  }catch{
    return NextResponse.json({error:"Feedback could not be saved."},{status:503});
  }
}
