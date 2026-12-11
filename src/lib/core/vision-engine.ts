import "server-only";
import Groq from "groq-sdk";
import {GoogleGenAI} from "@google/genai";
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
type GeminiModel={name?:string;supportedGenerationMethods?:string[]};
let geminiGenerateCache:{expiresAt:number;models:string[]}|null=null;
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
async function geminiGenerateModels(){
  if(geminiGenerateCache&&geminiGenerateCache.expiresAt>Date.now())return geminiGenerateCache.models;
  try{
    const apiKey=requireEnv(env.geminiApiKey,"GEMINI_API_KEY");
    const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",{
      headers:{"x-goog-api-key":apiKey},cache:"no-store",signal:AbortSignal.timeout(3500)
    });
    if(!response.ok)return [];
    const data=await response.json() as {models?:GeminiModel[]};
    const models=(data.models??[])
      .filter(model=>model.name&&model.supportedGenerationMethods?.includes("generateContent"))
      .map(model=>String(model.name).replace(/^models\//,""))
      .filter(name=>!/embedding|live|transcribe|image|audio|tts/i.test(name));
    geminiGenerateCache={expiresAt:Date.now()+45_000,models};
    return models;
  }catch{return [];}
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
async function analyseImageWithGemini(bytes:Buffer,mimeType:string,instruction:string,onUsage?:VisionUsageReporter){
  const apiKey=requireEnv(env.geminiApiKey,"GEMINI_API_KEY");
  const ai=new GoogleGenAI({apiKey,httpOptions:{apiVersion:"v1beta"}});
  const discovered=await geminiGenerateModels();
  const preferred=[env.geminiDocumentModel,"gemini-4-flash","gemini-3.8-flash"].filter(Boolean);
  const models=Array.from(new Set([...preferred.filter(model=>!discovered.length||discovered.includes(model)),...discovered]));
  let lastError:unknown;
  for(const [index,model] of models.entries()){
    let usageRecorded=false;
    try{
      const response=await ai.models.generateContent({
        model,
        contents:[{role:"user",parts:[
          {text:instruction||"Analyse this image or document carefully. Extract visible text, explain diagrams, charts, tables and important details. State uncertainty."},
          {inlineData:{mimeType,data:bytes.toString("base64")}}
        ]}]
      });
      await reportVisionUsage(onUsage,readModelTokenUsage({usage_metadata:response.usageMetadata}),"Gemini",model);usageRecorded=true;
      if(response.text?.trim())return response.text;
      throw new Error("Gemini returned no vision analysis text.");
    }catch(error){
      lastError=error;
      if(!usageRecorded)await reportVisionUsage(onUsage,readModelTokenUsage({}),"Gemini",model);
      if(index===models.length-1||!retryable(error))throw error;
    }
  }
  throw lastError??new Error("No active Gemini vision model is available.");
}
async function analyseImage(mimeType:string,bytes:Buffer,instruction:string,onUsage?:VisionUsageReporter){
  try{return await analyseImageWithGroq(mimeType,bytes,instruction,onUsage);}
  catch(groqError){
    try{return await analyseImageWithGemini(bytes,mimeType,instruction,onUsage);}
    catch(geminiError){
      const groqMessage=groqError instanceof Error?groqError.message:"Groq vision is unavailable.";
      const geminiMessage=geminiError instanceof Error?geminiError.message:"Gemini vision is unavailable.";
      throw new Error("Image analysis failed on both providers. Groq: "+groqMessage+" Gemini: "+geminiMessage);
    }
  }
}
async function analyseScannedPdf(bytes:Buffer,instruction:string,onUsage?:VisionUsageReporter){
  return analyseImageWithGemini(bytes,"application/pdf",instruction||"Read and analyse this scanned PDF. Describe its structure, details, tables, diagrams and conclusions.",onUsage);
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
