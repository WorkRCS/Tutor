import "server-only";
import Groq from "groq-sdk";
import {extractText} from "unpdf";
import mammoth from "mammoth";
import {env,requireEnv} from "@/lib/config/env";
import type {ChatAttachment} from "@/lib/types";
import {readModelTokenUsage,type ModelTokenUsage} from "@/lib/core/token-usage";

const MAX_FILE_BYTES=10*1024*1024;
export type VisionUsageReporter=(usage:ModelTokenUsage&{provider:"Groq"|"Gemini";model:string})=>Promise<void>|void;
async function reportVisionUsage(onUsage:VisionUsageReporter|undefined,usage:ModelTokenUsage,provider:"Groq"|"Gemini",model:string){
  if(!onUsage)return;
  try{await onUsage({...usage,provider,model});}
  catch(error){console.warn("[Tutor] Vision token usage could not be recorded.",error);}
}
const allowedTypes=new Set([
  "image/jpeg","image/png","image/webp","application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain","text/markdown","text/csv"
]);
const extensionTypes:Record<string,string>={
  ".jpg":"image/jpeg",
  ".jpeg":"image/jpeg",
  ".png":"image/png",
  ".webp":"image/webp",
  ".pdf":"application/pdf",
  ".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt":"text/plain",
  ".md":"text/markdown",
  ".markdown":"text/markdown",
  ".csv":"text/csv"
};
function resolveMimeType(file:File):string{
  const raw=(file.type||"").split(";")[0].trim().toLowerCase();
  if(raw==="image/jpg")return "image/jpeg";
  if(raw==="text/x-markdown")return "text/markdown";
  if(allowedTypes.has(raw))return raw;
  const dot=file.name.lastIndexOf(".");
  const ext=dot>=0?file.name.slice(dot).toLowerCase():"";
  return extensionTypes[ext]??raw;
}
const GROQ_VISION_FALLBACKS=["qwen/qwen3.8-27b","meta-models/muse-spark-open"];
let groqVisionCache:{expiresAt:number;models:string[]}|null=null;

function getGroq(){return new Groq({apiKey:requireEnv(env.groqApiKey,"GROQ_API_KEY"),timeout:12000});}
function retryable(error:unknown){
  const status=Number((error as {status?:number;statusCode?:number}|null)?.status
    ??(error as {statusCode?:number}|null)?.statusCode??0);
  const message=error instanceof Error?error.message.toLowerCase():"";
  if([400,401,403].includes(status)||/invalid api key|unauthorized|permission denied/.test(message))return false;
  return [404,408,409,429,500,502,503,504].includes(status)
    ||/model.*(not found|unavailable|unsupported)|overloaded|rate.?limit|resource exhausted/.test(message);
}
async function groqVisionModels(){
  if(groqVisionCache&&groqVisionCache.expiresAt>Date.now())return groqVisionCache.models;
  try{
    const response=await getGroq().models.list();
    const available=new Set(response.data.map(model=>model.id));
    const discoveredVision=Array.from(available).filter(model=>/^qwen\/qwen3\.\d+-\d+b$/i.test(model)||/muse-spark|vision|llava|pixtral/i.test(model));
    const models=Array.from(new Set([env.groqVisionModel,...GROQ_VISION_FALLBACKS,...discoveredVision].filter(Boolean))).filter(model=>available.has(model));
    groqVisionCache={expiresAt:Date.now()+45_000,models};
    return models;
  }catch{return Array.from(new Set([env.groqVisionModel,...GROQ_VISION_FALLBACKS].filter(Boolean)));}
}
async function analyseImageWithGroq(mimeType:string,bytes:Buffer,instruction:string,onUsage?:VisionUsageReporter){
  let lastError:unknown;
  const models=await groqVisionModels();
  for(const [index,model] of models.entries()){
    let usageRecorded=false;
    try{
      const response=await getGroq().chat.completions.create({
        model,temperature:0.2,max_completion_tokens:1600,
        messages:[{role:"user",content:[
          {type:"text",text:instruction||"Describe this image accurately. Extract visible text, identify important objects, explain diagrams or charts, and mention uncertainty."},
          {type:"image_url",image_url:{url:"data:"+mimeType+";base64,"+bytes.toString("base64")}}
        ]}]
      });
      await reportVisionUsage(onUsage,readModelTokenUsage({response_metadata:{usage:response.usage}}),"Groq",model);usageRecorded=true;
      const content=response.choices[0]?.message?.content;
      if(typeof content!=="string"||!content.trim())throw new Error("The vision model returned no analysis text.");
      return content;
    }catch(error){
      lastError=error;
      if(!usageRecorded)await reportVisionUsage(onUsage,readModelTokenUsage({}),"Groq",model);
      if(index===models.length-1||!retryable(error))throw error;
    }
  }
  throw lastError??new Error("No active Groq vision model is available.");
}
async function analyseImage(mimeType:string,bytes:Buffer,instruction:string,onUsage?:VisionUsageReporter){
  return analyseImageWithGroq(mimeType,bytes,instruction,onUsage);
}
async function analyseScannedPdf(_bytes:Buffer,_instruction:string,_onUsage?:VisionUsageReporter):Promise<string>{
  throw new Error("This PDF has no extractable text and needs page-image OCR. Tutor file analysis is configured for Groq vision; Gemini is reserved for Live. Export the scanned pages as PNG or JPEG and attach those images instead.");
}
export async function analyseUpload(file:File,instruction:string,onUsage?:VisionUsageReporter):Promise<ChatAttachment>{
  if(file.size>MAX_FILE_BYTES)throw new Error(file.name+" is larger than the 10 MB file limit.");
  const mimeType=resolveMimeType(file);
  if(!allowedTypes.has(mimeType))throw new Error(file.name+" has an unsupported file type.");
  const bytes=Buffer.from(await file.arrayBuffer());
  let analysis="";
  if(mimeType.startsWith("image/"))analysis=await analyseImage(mimeType,bytes,instruction,onUsage);
  else if(mimeType==="application/pdf"){
    const parsed=await extractText(new Uint8Array(bytes),{mergePages:true});
    const extracted=typeof parsed.text==="string"?parsed.text.trim():"";
    analysis=extracted.length>80
      ?"Extracted PDF text (first 24,000 characters):\n"+extracted.slice(0,24000)
      :await analyseScannedPdf(bytes,instruction,onUsage);
  }else if(mimeType==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"){
    const parsed=await mammoth.extractRawText({buffer:bytes});
    analysis=parsed.value.trim().slice(0,24000);
  }else analysis=bytes.toString("utf8").slice(0,24000);
  return {name:file.name,type:mimeType,size:file.size,analysis:analysis||"No readable text was found in this file."};
}
export function attachmentPrompt(attachments:ChatAttachment[]){
  return attachments.map(file=>
    "FILE: "+file.name+" ("+file.type+")\nANALYSIS / EXTRACTED CONTENT:\n"+(file.analysis??"No content extracted.")
  ).join("\n\n---\n\n");
}
