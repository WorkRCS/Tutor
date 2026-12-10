import {NextResponse} from "next/server";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {listCodeTasks,saveCodeTask,type CodeTaskDocument,type CodeTaskMessage,type CodeTaskOperation,type CodeTaskSnapshotFile,type CodeTaskStep} from "@/lib/db/mongodb";
import {logTutorError} from "@/lib/core/error-handler";
export const runtime="nodejs";
export const maxDuration=30;

function parseTask(body:unknown):Omit<CodeTaskDocument,"createdAt"|"updatedAt"|"ownerId">{
  if(!body||typeof body!=="object")throw new Error("Invalid task data.");
  const value=body as Record<string,unknown>;
  const id=String(value.id??"");
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error("Invalid task ID.");
  const title=String(value.title??"").trim().slice(0,120)||"Untitled coding task";
  const projectRoot=String(value.projectRoot??"").trim().slice(0,160);
  const status=value.status==="error"||value.status==="applied"||value.status==="running"?"error"===value.status?"error":value.status:"complete";
  const messages=(Array.isArray(value.messages)?value.messages:[]).slice(-80).filter((item):item is CodeTaskMessage=>!!item&&typeof item==="object"&&typeof (item as CodeTaskMessage).id==="string"&&((item as CodeTaskMessage).role==="user"||(item as CodeTaskMessage).role==="assistant")&&typeof (item as CodeTaskMessage).content==="string").map(item=>({id:item.id,role:item.role,content:item.content.slice(0,100000),...(item.createdAt?{createdAt:String(item.createdAt).slice(0,40)}:{})}));
  const steps=(Array.isArray(value.steps)?value.steps:[]).slice(-240).filter((item):item is CodeTaskStep=>!!item&&typeof item==="object"&&typeof (item as CodeTaskStep).id==="string"&&typeof (item as CodeTaskStep).label==="string").map(item=>({id:item.id,label:item.label.slice(0,240),kind:String(item.kind??"step").slice(0,40),status:item.status==="error"||item.status==="complete"?"error"===item.status?"error":"complete":"active",...(item.detail?{detail:String(item.detail).slice(0,1200)}:{})}));
  const operations:CodeTaskOperation[]=[];
  let operationBytes=0;
  for(const op of (Array.isArray(value.operations)?value.operations:[]).slice(0,120)){
    if(!op||typeof op!=="object")continue;
    const item=op as Record<string,unknown>,path=String(item.path??"");
    if(!path||path.length>500||path.split(/[\\/]/).some(part=>part===".."||part==="."))continue;
    if(item.type==="write"&&typeof item.content==="string"&&item.content.length<=240000){
      operationBytes+=Buffer.byteLength(item.content,"utf8");
      if(operationBytes>1_500_000)break;
      operations.push({type:"write",path,content:item.content,created:item.created===true,...(item.saved===true?{saved:true}:{})});
    }else if(item.type==="delete")operations.push({type:"delete",path});
    else if(item.type==="mkdir")operations.push({type:"mkdir",path});
  }
  const snapshot:CodeTaskSnapshotFile[]=[];
  let snapshotBytes=0;
  for(const file of (Array.isArray(value.snapshot)?value.snapshot:[]).slice(0,1500)){
    if(!file||typeof file!=="object")continue;
    const item=file as Record<string,unknown>;
    if(typeof item.path!=="string"||typeof item.content!=="string"||item.path.length>500||item.path.split(/[\\/]/).some(part=>part===".."||part==="."))continue;
    const size=Buffer.byteLength(item.content,"utf8");
    if(size>240000||snapshotBytes+size>2_500_000)continue;
    snapshot.push({path:item.path,content:item.content,size});snapshotBytes+=size;
  }
  const testResults=(Array.isArray(value.testResults)?value.testResults:[]).slice(-20).filter(item=>!!item&&typeof item==="object").map(item=>{
    const row=item as Record<string,unknown>;
    return {script:String(row.script??"unknown").slice(0,80),ok:row.ok===true,exitCode:Number(row.exitCode??1),output:String(row.output??"").slice(-20000)};
  });
  const serialized=JSON.stringify({messages,steps,operations,snapshot,testResults});
  if(Buffer.byteLength(serialized,"utf8")>8*1024*1024)throw new Error("Task history is too large to save. Reduce the selected workspace.");
  return {id,title,projectRoot,status,messages,steps,operations,snapshot,testResults};
}
export async function GET(){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const ownerId=await getTutorBrowserScope();
    const tasks=await listCodeTasks(ownerId,60);
    return NextResponse.json(tasks.map(item=>({id:item.id,title:item.title,projectRoot:item.projectRoot,status:item.status,updatedAt:item.updatedAt,createdAt:item.createdAt,changeCount:item.operations?.length??0})),{headers:{"Cache-Control":"no-store"}});
  }catch(error){logTutorError(diagnosticId,"list code task history",error);return NextResponse.json({error:"Tutor X history is unavailable.",diagnosticId},{status:503});}
}
export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const body=await request.json(),task=parseTask(body),ownerId=await getTutorBrowserScope();
    await saveCodeTask({...task,ownerId});
    return NextResponse.json({saved:true,id:task.id},{headers:{"Cache-Control":"no-store"}});
  }catch(error){logTutorError(diagnosticId,"save code task history",error);return NextResponse.json({error:error instanceof Error?error.message:"Tutor X task could not be saved.",diagnosticId},{status:503});}
}
