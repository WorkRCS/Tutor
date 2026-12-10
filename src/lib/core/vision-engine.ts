import "server-only";
import Groq from "groq-sdk";
import {GoogleGenAI} from "@google/genai";
import {extractText} from "unpdf";
import mammoth from "mammoth";
import {env,requireEnv} from "@/lib/config/env";
import type {ChatAttachment} from "@/lib/types";
const MAX_FILE_BYTES=10*1024*1024;
const allowedTypes=new Set([
  "image/jpeg","image/png","image/webp","application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain","text/markdown","text/csv"
]);
function getGroq(){return new Groq({apiKey:requireEnv(env.groqApiKey,"GROQ_API_KEY")});}
async function analyseImage(file:File,bytes:Buffer,instruction:string){
  const response=await getGroq().chat.completions.create({
    model:env.groqVisionModel,temperature:0.2,max_completion_tokens:1400,
    messages:[{role:"user",content:[
      {type:"text",text:instruction||"Describe this image accurately. Extract visible text, identify important objects, explain diagrams or charts, and mention uncertainty."},
      {type:"image_url",image_url:{url:"data:"+file.type+";base64,"+bytes.toString("base64")}}
    ]}]
  });
  const content=response.choices[0]?.message?.content;
  return typeof content==="string"?content:"The image was received, but no analysis text was returned.";
}
async function analyseScannedPdf(bytes:Buffer,instruction:string){
  const ai=new GoogleGenAI({apiKey:requireEnv(env.geminiApiKey,"GEMINI_API_KEY")});
  const model=requireEnv(env.geminiDocumentModel,"GEMINI_DOCUMENT_MODEL");
  const response=await ai.models.generateContent({
    model,
    contents:[{role:"user",parts:[
      {text:instruction||"Read and analyse this PDF. Describe its structure, details, tables, diagrams and conclusions."},
      {inlineData:{mimeType:"application/pdf",data:bytes.toString("base64")}}
    ]}]
  });
  return response.text||"The PDF was processed, but no analysis text was returned.";
}
export async function analyseUpload(file:File,instruction:string):Promise<ChatAttachment>{
  if(file.size>MAX_FILE_BYTES)throw new Error(file.name+" is larger than the 10 MB file limit.");
  if(!allowedTypes.has(file.type))throw new Error(file.name+" has an unsupported file type.");
  const bytes=Buffer.from(await file.arrayBuffer());
  let analysis="";
  if(file.type.startsWith("image/"))analysis=await analyseImage(file,bytes,instruction);
  else if(file.type==="application/pdf"){
    const parsed=await extractText(new Uint8Array(bytes),{mergePages:true});
    const extracted=typeof parsed.text==="string"?parsed.text.trim():"";
    analysis=extracted.length>80
      ?"Extracted PDF text (first 24,000 characters):\n"+extracted.slice(0,24000)
      :await analyseScannedPdf(bytes,instruction);
  }else if(file.type==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"){
    const parsed=await mammoth.extractRawText({buffer:bytes});
    analysis=parsed.value.trim().slice(0,24000);
  }else analysis=bytes.toString("utf8").slice(0,24000);
  return {name:file.name,type:file.type,size:file.size,analysis:analysis||"No readable text was found in this file."};
}
export function attachmentPrompt(attachments:ChatAttachment[]){
  return attachments.map(file=>
    "FILE: "+file.name+" ("+file.type+")\nANALYSIS / EXTRACTED CONTENT:\n"+(file.analysis??"No content extracted.")
  ).join("\n\n---\n\n");
}