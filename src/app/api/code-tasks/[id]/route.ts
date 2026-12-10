import {NextResponse} from "next/server";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {deleteCodeTask,loadCodeTask} from "@/lib/db/mongodb";
import {logTutorError} from "@/lib/core/error-handler";
export const runtime="nodejs";
type Context={params:Promise<{id:string}>};
export async function GET(_request:Request,context:Context){
 const diagnosticId=crypto.randomUUID().slice(0,8);
 try{const {id}=await context.params,ownerId=await getTutorBrowserScope();const task=await loadCodeTask(id,ownerId);if(!task)return NextResponse.json({error:"Coding task not found."},{status:404});return NextResponse.json(task,{headers:{"Cache-Control":"no-store"}});}
 catch(error){logTutorError(diagnosticId,"load code task history",error);return NextResponse.json({error:"Tutor X history could not be loaded.",diagnosticId},{status:503});}
}
export async function DELETE(_request:Request,context:Context){
 const diagnosticId=crypto.randomUUID().slice(0,8);
 try{const {id}=await context.params,ownerId=await getTutorBrowserScope();const result=await deleteCodeTask(id,ownerId);if(!result.deletedCount)return NextResponse.json({error:"Coding task not found."},{status:404});return NextResponse.json({deleted:true});}
 catch(error){logTutorError(diagnosticId,"delete code task history",error);return NextResponse.json({error:"Tutor X history could not be deleted.",diagnosticId},{status:503});}
}
