import {NextResponse} from "next/server";
import {env} from "@/lib/config/env";
import {appendConversationMessage} from "@/lib/db/mongodb";
import type {ChatMessage,GeneratedImage} from "@/lib/types";

export const runtime="nodejs";
export const maxDuration=300;

const IMAGE_MODELS=[
  "@cf/black-forest-labs/flux-2-dev",
  "@cf/black-forest-labs/flux-2-klein-9b",
  "@cf/black-forest-labs/flux-2-klein-4b",
  "@cf/black-forest-labs/flux-1-schnell",
] as const;

function dimensions(prompt:string){
  const value=prompt.toLowerCase();
  if(/poster|পোস্টার|portrait|পোর্ট্রেট|book cover|কভার/.test(value))return {width:832,height:1216};
  if(/thumbnail|থাম্বনেইল|youtube|banner|ব্যানার|wide|landscape/.test(value))return {width:1280,height:720};
  if(/avatar|অ্যাভাটার|profile picture|প্রোফাইল|dp|icon/.test(value))return {width:1024,height:1024};
  if(/story|reel|৯:১৬|9:16|vertical/.test(value))return {width:768,height:1344};
  if(/4:5|instagram post|social post/.test(value))return {width:1024,height:1280};
  return {width:1024,height:1024};
}
function imageBytes(buffer:ArrayBuffer,contentType:string){
  const type=contentType.split(";")[0].trim().toLowerCase();
  if(type==="image/png"||type==="image/jpeg"||type==="image/webp")return {bytes:Buffer.from(buffer),type};
  return null;
}
async function runModel(model:string,prompt:string,size:{width:number;height:number},token:string,accountId:string,reference?:{bytes:Buffer;type:string}){
  const url="https://api.cloudflare.com/client/v4/accounts/"+accountId+"/ai/run/"+model;
  let response:Response;
  if(model.includes("flux-2-")){
    const form=new FormData();form.set("prompt",prompt);form.set("width",String(size.width));form.set("height",String(size.height));form.set("guidance","4");
    if(reference)form.set("image",new Blob([new Uint8Array(reference.bytes)],{type:reference.type}),"reference-image");
    response=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token},body:form,signal:AbortSignal.timeout(240000)});
  }else{
    if(reference)throw new Error("This fallback model does not support image editing.");
    response=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({prompt,steps:8}),signal:AbortSignal.timeout(240000)});
  }
  if(!response.ok){
    const detail=(await response.text()).slice(0,700);
    throw new Error("Cloudflare "+response.status+": "+detail);
  }
  const contentType=response.headers.get("content-type")??"";
  if(contentType.includes("image/")){
    const result=imageBytes(await response.arrayBuffer(),contentType);
    if(result)return result;
  }
  const payload=await response.json() as {result?:unknown;success?:boolean;errors?:Array<{message?:string}>};
  const raw=typeof payload.result==="string"?payload.result:
    payload.result&&typeof payload.result==="object"&&"image" in payload.result?String((payload.result as {image:unknown}).image):"";
  if(raw){
    const base64=raw.replace(/^data:image\/[^;]+;base64,/,"");
    const bytes=Buffer.from(base64,"base64");
    if(bytes.length>0)return {bytes,type:"image/png"};
  }
  throw new Error(payload.errors?.map(item=>item.message).join("; ")||"Cloudflare returned no image.");
}

export async function POST(request:Request){
  try{
    if(!env.cloudflareAccountId||!env.cloudflareApiToken){
      return NextResponse.json({error:"Image generation is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the server environment."},{status:503});
    }
    const body=await request.json() as {prompt?:unknown;conversationId?:unknown;incognito?:unknown;referenceImage?:unknown};
    const prompt=typeof body.prompt==="string"?body.prompt.trim():"";
    const conversationId=typeof body.conversationId==="string"?body.conversationId:"";
    const incognito=body.incognito===true;
    if(prompt.length<3||prompt.length>4000)return NextResponse.json({error:"Write an image prompt between 3 and 4,000 characters."},{status:400});
    if(!incognito&&!conversationId)return NextResponse.json({error:"A conversation is required to save this image."},{status:400});
    let reference:{bytes:Buffer;type:string}|undefined;
    if(typeof body.referenceImage==="string"){
      const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(body.referenceImage);
      if(!match)return NextResponse.json({error:"Reference image must be a PNG, JPEG or WebP data URL."},{status:400});
      reference={type:match[1],bytes:Buffer.from(match[2],"base64")};
      if(reference.bytes.length>8*1024*1024)return NextResponse.json({error:"Reference image must be smaller than 8 MB."},{status:413});
    }
    const size=dimensions(prompt);
    const attempts=IMAGE_MODELS.filter(model=>!(reference&&model.endsWith("flux-1-schnell")));
    const failures:string[]=[];
    let generated:{bytes:Buffer;type:string}|null=null;
    let selectedModel="";
    for(const model of attempts){
      try{generated=await runModel(model,prompt,size,env.cloudflareApiToken,env.cloudflareAccountId,reference);selectedModel=model;break;}
      catch(error){failures.push(model+": "+(error instanceof Error?error.message:"request failed"));}
    }
    if(!generated)return NextResponse.json({error:"All available image models failed. "+failures.join(" | ").slice(0,1200)},{status:502});
    const now=new Date().toISOString();
    const imageId=crypto.randomUUID();
    const generatedImage:GeneratedImage={id:imageId,prompt,model:selectedModel,mimeType:generated.type,width:size.width,height:size.height,createdAt:now,url:""};
    if(incognito){
      generatedImage.url="data:"+generated.type+";base64,"+generated.bytes.toString("base64");
    }else{
      const {saveGeneratedImage}=await import("@/lib/db/mongodb");
      const storedId=await saveGeneratedImage({bytes:generated.bytes,filename:"tutor-"+imageId+".png",contentType:generated.type,metadata:{prompt,model:selectedModel,conversationId,createdAt:now,width:size.width,height:size.height}});
      generatedImage.id=storedId;generatedImage.url="/api/images/"+storedId;
      const userMessage:ChatMessage={id:crypto.randomUUID(),role:"user",content:"🎨 "+prompt,createdAt:now};
      const assistantMessage:ChatMessage={id:crypto.randomUUID(),role:"assistant",content:"",createdAt:now,images:[generatedImage]};
      try{
        await appendConversationMessage(conversationId,prompt.slice(0,72)||"Image generation",userMessage);
        await appendConversationMessage(conversationId,prompt.slice(0,72)||"Image generation",assistantMessage);
      }catch(error){
        return NextResponse.json({error:"The image was generated but could not be saved to chat history. Check MongoDB and try again.",detail:error instanceof Error?error.message:"Database error."},{status:503});
      }
    }
    return NextResponse.json({image:generatedImage,saved:!incognito},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    return NextResponse.json({error:error instanceof Error?error.message:"Image generation failed."},{status:500});
  }
}
