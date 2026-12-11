import {NextResponse} from "next/server";
import {randomInt} from "node:crypto";
import sharp from "sharp";
import {env} from "@/lib/config/env";
import {appendConversationMessage,loadConversation,loadGeneratedImage,recordTutorUsageEvent,storeGeneratedImage} from "@/lib/db/mongodb";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {readModelTokenUsage,type ModelTokenUsage} from "@/lib/core/token-usage";
import {logTutorError,safeTutorError} from "@/lib/core/error-handler";
import {getRedisClient} from "@/lib/core/cache-engine";
import type {ChatAttachment,ChatMessage,GeneratedImage} from "@/lib/types";

export const runtime="nodejs";
export const maxDuration=120;

type ImageSize={width:number;height:number;aspectRatio:string;format:"square"|"portrait"|"landscape"|"banner"};
type ReferenceImage={buffer:Buffer;mimeType:string;name:string};
type ImageModel={
  id:string;
  label:string;
  api:"workers-form"|"workers-json";
  supportsReferences:boolean;
};

// Every fallback is a Cloudflare Workers AI model. Reference-image edits are
// routed only to models with documented image-input support.
const CLOUDFLARE_MODELS:ImageModel[]=[
  {id:"@cf/black-forest-labs/flux-2-dev",label:"FLUX.2 Dev",api:"workers-form",supportsReferences:true},
  {id:"@cf/black-forest-labs/flux-2-klein-9b",label:"FLUX.2 Klein 9B",api:"workers-form",supportsReferences:true},
  {id:"@cf/black-forest-labs/flux-2-klein-4b",label:"FLUX.2 Klein 4B",api:"workers-form",supportsReferences:true},
  {id:"@cf/leonardo/phoenix-1.0",label:"Leonardo Phoenix 1.0",api:"workers-json",supportsReferences:false},
  {id:"@cf/leonardo/lucid-origin",label:"Leonardo Lucid Origin",api:"workers-json",supportsReferences:false},
  {id:"@cf/stabilityai/stable-diffusion-xl-base-1.0",label:"Stable Diffusion XL",api:"workers-json",supportsReferences:false},
  {id:"@cf/black-forest-labs/flux-1-schnell",label:"FLUX.1 Schnell",api:"workers-json",supportsReferences:false}
];

const modelCooldowns=new Map<string,number>();
const CLOUDFLARE_IMAGE_COOLDOWN_KEY="tutor:cloudflare:image-provider-cooldown";
let localProviderCooldownUntil=0;
function statusOf(error:unknown){return error&&typeof error==="object"&&"status" in error?Number((error as {status?:unknown}).status):0;}
function isRateLimitError(error:unknown){const message=error instanceof Error?error.message.toLowerCase():"";return statusOf(error)===429||/rate.?limit|quota|resource exhausted/.test(message);}
async function readProviderCooldown(){
  if(localProviderCooldownUntil>Date.now())return localProviderCooldownUntil;
  try{const stored=await getRedisClient()?.get<number>(CLOUDFLARE_IMAGE_COOLDOWN_KEY);const until=Number(stored??0);if(until>Date.now())localProviderCooldownUntil=until;}catch{}
  return localProviderCooldownUntil;
}
async function pauseCloudflareImageProvider(milliseconds=60_000){
  localProviderCooldownUntil=Date.now()+milliseconds;
  try{await getRedisClient()?.set(CLOUDFLARE_IMAGE_COOLDOWN_KEY,localProviderCooldownUntil,{ex:Math.ceil(milliseconds/1000)});}catch{}
}
function isModelCooledDown(id:string){
  const until=modelCooldowns.get(id);
  if(!until)return false;
  if(until<=Date.now()){modelCooldowns.delete(id);return false;}
  return true;
}
function markModelCooldown(id:string,error:unknown){
  const status=error&&typeof error==="object"&&"status" in error?Number((error as {status?:unknown}).status):0;
  const message=error instanceof Error?error.message.toLowerCase():"";
  if(status===429||/rate.?limit|quota|resource exhausted/.test(message))modelCooldowns.set(id,Date.now()+60_000);
  else if(status===400||status===403||status===404||/rejected|not found|unsupported|permission/.test(message))modelCooldowns.set(id,Date.now()+600_000);
  else modelCooldowns.set(id,Date.now()+30_000);
}
function inferImageSize(prompt:string):ImageSize{
  const value=prompt.toLowerCase();
  if(/thumbnail|youtube cover|video cover|ভিডিও থাম্বনেইল|থাম্বনেইল/.test(value))return {width:1536,height:864,aspectRatio:"16:9",format:"landscape"};
  if(/poster|movie poster|event poster|পোস্টার|পোস্টারের/.test(value))return {width:1024,height:1536,aspectRatio:"2:3",format:"portrait"};
  if(/avatar|profile picture|profile photo|dp\b|প্রোফাইল ছবি|অ্যাভাটার/.test(value))return {width:1024,height:1024,aspectRatio:"1:1",format:"square"};
  if(/story|reel cover|phone wallpaper|৯:১৬|9:16|স্টোরি/.test(value))return {width:864,height:1536,aspectRatio:"9:16",format:"portrait"};
  if(/banner|header image|website hero|cover photo|ব্যানার|কভার ছবি/.test(value))return {width:1536,height:512,aspectRatio:"3:1",format:"banner"};
  if(/landscape|wide|horizontal|প্রশস্ত|ল্যান্ডস্কেপ/.test(value))return {width:1536,height:1024,aspectRatio:"3:2",format:"landscape"};
  if(/portrait|vertical|পোর্ট্রেট|লম্বা ছবি/.test(value))return {width:1024,height:1536,aspectRatio:"2:3",format:"portrait"};
  return {width:1024,height:1024,aspectRatio:"1:1",format:"square"};
}

function progress(percent:number,stage:string,extra:Record<string,unknown>={}){
  return {type:"progress",progress:{percent,stage,...extra}};
}

function withTimeout<T>(promise:Promise<T>,milliseconds:number,message:string):Promise<T>{
  return new Promise<T>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error(message)),milliseconds);
    promise.then(
      value=>{clearTimeout(timer);resolve(value);},
      error=>{clearTimeout(timer);reject(error);}
    );
  });
}

function readBase64Image(value:string):{buffer:Buffer;mimeType:string}|null{
  const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if(!match)return null;
  return {mimeType:match[1],buffer:Buffer.from(match[2],"base64")};
}

function reportedNeurons(headerValue:string|null,bodyValue:unknown):number|null{
   const header=headerValue===null?null:Number(headerValue);
   if(header!==null&&Number.isFinite(header)&&header>=0)return header;
   return typeof bodyValue==="number"&&Number.isFinite(bodyValue)&&bodyValue>=0?bodyValue:null;
 }
 async function imageFromCloudflareResponse(response:Response,signal:AbortSignal):Promise<{buffer:Buffer;mimeType:string;neurons:number|null;tokenUsage:ModelTokenUsage}>{
   const responseNeurons=reportedNeurons(response.headers.get("cf-ai-neurons"),null);
  if(!response.ok){
    const text=await response.text().catch(()=>"");
    const message=text.toLowerCase();
    const status=response.status;
    const reason=status===429?"rate limited":status===401||status===403?"Cloudflare token or model permission was rejected":status>=500?"Cloudflare model service is unavailable":"model request was rejected";
    throw Object.assign(new Error(reason),{status,detail:message.slice(0,350),neurons:responseNeurons,tokenUsage:readModelTokenUsage({})});
  }
  const contentType=response.headers.get("content-type")??"";
  if(contentType.startsWith("image/")){
    return {buffer:Buffer.from(await response.arrayBuffer()),mimeType:contentType.split(";")[0],neurons:responseNeurons,tokenUsage:readModelTokenUsage({})};
  }
  const text=await response.text();
  let payload:unknown;
  try{payload=JSON.parse(text);}catch{throw new Error("Cloudflare returned an unsupported image response.");}
  if(!payload||typeof payload!=="object")throw new Error("Cloudflare returned an empty image response.");
  const body=payload as {success?:boolean;errors?:Array<{message?:string}>;usage?:{neurons?:unknown};result?:{image?:unknown;output?:unknown;url?:unknown;usage?:{neurons?:unknown}};image?:unknown;output?:unknown;url?:unknown;state?:string};
  const result=body.result??body;
  const neurons=responseNeurons??reportedNeurons(null,result.usage?.neurons??body.usage?.neurons);
  const tokenUsage=readModelTokenUsage({response_metadata:{usage:result.usage??body.usage}});
  if(body.success===false){
    throw Object.assign(new Error(body.errors?.[0]?.message||"Cloudflare could not complete the image request."),{status:response.status,neurons,tokenUsage});
  }
  if(body.state&&body.state.toLowerCase()!=="completed"){
    throw Object.assign(new Error("The image model did not return a completed result."),{status:response.status,neurons,tokenUsage});
  }
  const image=(result.image??result.output??result.url);
  if(typeof image!=="string")throw new Error("Cloudflare did not return an image.");
  const inline=readBase64Image(image);
  if(inline)return {...inline,neurons,tokenUsage};
  if(/^https:\/\//i.test(image)){
    const imageResponse=await fetch(image,{signal,redirect:"error"});
    if(!imageResponse.ok)throw new Error("The generated image could not be downloaded from Cloudflare.");
    const mimeType=(imageResponse.headers.get("content-type")??"image/png").split(";")[0];
    if(!mimeType.startsWith("image/"))throw new Error("Cloudflare returned a non-image file.");
    return {buffer:Buffer.from(await imageResponse.arrayBuffer()),mimeType,neurons,tokenUsage};
  }
  const base64=image.replace(/^data:image\/[^;]+;base64,/,"");
  if(!/^[A-Za-z0-9+/=]+$/.test(base64))throw new Error("Cloudflare returned invalid image data.");
  return {buffer:Buffer.from(base64,"base64"),mimeType:"image/png",neurons,tokenUsage};
}

async function runCloudflareModel(
  model:ImageModel,
  prompt:string,
  size:ImageSize,
  references:ReferenceImage[],
  seed:number,
  accountId:string,
  token:string,
  signal:AbortSignal
){
  let response:Response;
  if(model.api==="workers-json"){
    const input=model.id==="@cf/black-forest-labs/flux-1-schnell"
      ?{prompt,steps:4}
      :{
        prompt,width:size.width,height:size.height,seed,
        guidance:model.id==="@cf/leonardo/phoenix-1.0"?2:4.5,
        num_steps:25
      };
    response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+encodeURIComponent(accountId)+"/ai/run/"+model.id,{
      method:"POST",
      headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify(input),
      signal
    });
  }else{
    const form=new FormData();
    form.set("prompt",prompt);
    form.set("width",String(size.width));
    form.set("height",String(size.height));
    form.set("seed",String(seed));
    form.set("guidance","3.5");
    for(let index=0;index<references.length&&index<4;index++){
      const reference=references[index];
      const optimized=await sharp(reference.buffer,{limitInputPixels:30_000_000}).resize(512,512,{fit:"inside",withoutEnlargement:true}).png().toBuffer();
      form.set("input_image_"+index,new Blob([new Uint8Array(optimized)],{type:"image/png"}),reference.name||("reference-"+(index+1)+".png"));
    }
    response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+encodeURIComponent(accountId)+"/ai/run/"+model.id,{
      method:"POST",
      headers:{"Authorization":"Bearer "+token},
      body:form,
      signal
    });
  }
  return imageFromCloudflareResponse(response,signal);
}

async function applyTutorWatermark(input:Buffer):Promise<Buffer>{
  const image=sharp(input,{failOn:"error",limitInputPixels:30_000_000});
  const metadata=await image.metadata();
  const width=metadata.width??1024;
  const height=metadata.height??1024;
  const fontSize=Math.max(14,Math.round(width*.022));
  const horizontalPadding=Math.round(fontSize*.75);
  const verticalPadding=Math.round(fontSize*.48);
  const textWidth=Math.round(fontSize*3.15);
  const boxWidth=textWidth+horizontalPadding*2;
  const boxHeight=fontSize+verticalPadding*2;
  const margin=Math.max(14,Math.round(Math.min(width,height)*.022));
  const x=Math.max(0,width-margin-boxWidth);
  const y=Math.max(0,height-margin-boxHeight);
  const overlay=`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="${x}" y="${y}" width="${boxWidth}" height="${boxHeight}" rx="${Math.round(fontSize*.38)}" fill="#08111f" fill-opacity=".62"/>
    <text x="${x+horizontalPadding}" y="${y+verticalPadding+fontSize*.78}" fill="#ffffff" fill-opacity=".92" font-family="Arial,Helvetica,sans-serif" font-size="${fontSize}" font-weight="700" letter-spacing=".4">Tutor</text>
  </svg>`;
  return image.composite([{input:Buffer.from(overlay),left:0,top:0}]).png({compressionLevel:8}).toBuffer();
}

function sanitizeFilename(value:string){
  return value.normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,48)||"Tutor-image";
}

export async function POST(request:Request){
  let form:FormData;
  try{form=await request.formData();}
  catch{return NextResponse.json({error:"The image request could not be read."},{status:400});}

  const prompt=String(form.get("prompt")??"").trim();
  const conversationId=String(form.get("conversationId")??crypto.randomUUID());
  const incognito=String(form.get("incognito")??"false")==="true";
  if(prompt.length<3||prompt.length>2400)return NextResponse.json({error:"Add an image prompt between 3 and 2,400 characters."},{status:400});

  const uploads=form.getAll("files").filter((item):item is File=>item instanceof File&&item.size>0);
  const referenceData=String(form.get("referenceImage")??"");
  if(uploads.length>4)return NextResponse.json({error:"Use up to four reference images for an edit."},{status:400});
  if(uploads.some(file=>!file.type.startsWith("image/")))return NextResponse.json({error:"Image generation and editing accepts image references only."},{status:400});
  if(uploads.some(file=>file.size>8*1024*1024))return NextResponse.json({error:"Each reference image must be 8 MB or smaller."},{status:400});
  const inlineReference=referenceData?readBase64Image(referenceData):null;
  if(referenceData&&!inlineReference)return NextResponse.json({error:"The selected reference image is invalid. Please select it again."},{status:400});

  let referenceIds:string[]=[];
  try{
    const parsed=JSON.parse(String(form.get("referenceImageIds")??"[]")) as unknown;
    if(Array.isArray(parsed))referenceIds=parsed.filter((item):item is string=>typeof item==="string").slice(0,4);
  }catch{}
  if(uploads.length+referenceIds.length+(inlineReference?1:0)>4)return NextResponse.json({error:"Use up to four reference images in total."},{status:400});

  const size=inferImageSize(prompt);
  const diagnosticId=crypto.randomUUID().slice(0,8);
  const usageOwnerId=await getTutorBrowserScope();
  const stream=new ReadableStream<Uint8Array>({
    start(controller){
      const encoder=new TextEncoder();
      const send=(event:Record<string,unknown>)=>{
        if(request.signal.aborted)return;
        try{controller.enqueue(encoder.encode("data: "+JSON.stringify(event)+"\n\n"));}catch{}
      };
      const sendProgress=(percent:number,stage:string,extra:Record<string,unknown>={})=>send(progress(percent,stage,{width:size.width,height:size.height,aspectRatio:size.aspectRatio,...extra}));
      void (async()=>{
        let stage="preparing image generation";
        try{
          request.signal.throwIfAborted();
          const hasCloudflare=Boolean(env.cloudflareAccountId&&env.cloudflareApiToken);
          if(!hasCloudflare){
            throw new Error("Cloudflare image generation needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
          }
          const providerCooldownUntil=await readProviderCooldown();
          if(providerCooldownUntil>Date.now()){
            const seconds=Math.max(1,Math.ceil((providerCooldownUntil-Date.now())/1000));
            throw Object.assign(new Error("Cloudflare image generation is temporarily paused to avoid repeated provider calls. Please retry in about "+seconds+" seconds."),{status:429});
          }
          sendProgress(4,"Preparing your image",{detail:"Checking the requested format and quality"});
          const references:ReferenceImage[]=[];
          if(inlineReference)references.push({buffer:inlineReference.buffer,mimeType:inlineReference.mimeType,name:"previously-generated-image.png"});
          for(const file of uploads){
            references.push({buffer:Buffer.from(await file.arrayBuffer()),mimeType:file.type,name:file.name});
          }
          for(const id of referenceIds){
            request.signal.throwIfAborted();
            const saved=await loadGeneratedImage(id);
            if(!saved||saved.conversationId!==conversationId)throw new Error("A selected reference image is no longer available in this conversation.");
            references.push({buffer:saved.buffer,mimeType:saved.image.mimeType,name:saved.image.filename});
          }
          request.signal.throwIfAborted();
          let previous:Awaited<ReturnType<typeof loadConversation>>=null;
          if(!incognito){
            try{
              previous=await withTimeout(loadConversation(conversationId),7_000,"Chat history is temporarily unavailable.");
            }catch(error){
              logTutorError(diagnosticId,"load image conversation history (continuing without history)",error);
              send({type:"warning",message:"Your image is being created, but chat history is temporarily unavailable. It will still be shown here."});
            }
          }
          const title=previous?.title||prompt.slice(0,72);
          const userAttachments:ChatAttachment[]=uploads.map(file=>({name:file.name,type:file.type,size:file.size}));
          const userMessage:ChatMessage={
            id:crypto.randomUUID(),role:"user",content:prompt,createdAt:new Date().toISOString(),
            ...(userAttachments.length?{attachments:userAttachments}:{})
          };
          if(!incognito){
            stage="saving image prompt";
            sendProgress(8,"Preparing your request",{detail:"Adding this image request to chat history"});
            try{
              await withTimeout(appendConversationMessage(conversationId,title,userMessage),7_000,"Chat history is temporarily unavailable.");
            }catch(error){
              logTutorError(diagnosticId,"save image prompt (continuing without history)",error);
              send({type:"warning",message:"Your image is being created, but chat history is temporarily unavailable. It will still be shown here."});
            }
          }

          const compatible=references.length
            ?CLOUDFLARE_MODELS.filter(model=>model.supportsReferences)
            :CLOUDFLARE_MODELS;
          const models=compatible.filter(model=>!isModelCooledDown(model.id));
          if(!models.length)throw new Error("All supported image models are cooling down. Please retry shortly.");
          const seed=randomInt(1,2_147_483_647);
          let generated:{buffer:Buffer;mimeType:string;neurons:number|null;tokenUsage:ModelTokenUsage}|null=null;
          let selectedModel="";
          let lastFailure:unknown=null;
          let providerRateLimited=false;
          for(let index=0;index<models.length;index++){
            const model=models[index];
             const usageEventId=crypto.randomUUID();
            request.signal.throwIfAborted();
            stage="generating image with Cloudflare Workers AI";
            const percent=Math.min(48,14+index*5);
            sendProgress(percent,references.length?"Preparing your image edit":"Creating your image",{
              model:model.label,provider:"Cloudflare Workers AI",attempt:index+1,attempts:models.length,
              detail:(references.length?"Using your reference image(s)":"Building the requested composition")+" · Cloudflare Workers AI · "+model.label+" · model "+(index+1)+" of "+models.length
            });
            try{
              generated=await runCloudflareModel(model,prompt,size,references,seed,env.cloudflareAccountId,env.cloudflareApiToken,request.signal);
              try{
                await recordTutorUsageEvent({
                  id:usageEventId,ownerId:usageOwnerId,source:"image",provider:"Cloudflare Workers AI",model:model.id,status:generated.tokenUsage.status,
                  inputTokens:generated.tokenUsage.inputTokens,outputTokens:generated.tokenUsage.outputTokens,
                  otherTokens:generated.tokenUsage.otherTokens,totalTokens:generated.tokenUsage.totalTokens,
                  cachedInputTokens:generated.tokenUsage.cachedInputTokens,
                  billableUnits:generated.neurons,billableUnit:generated.neurons!==null?"neurons":null,durationSeconds:null
                });
              }catch(error){
                logTutorError(diagnosticId,"record image provider usage",error);
                send({type:"warning",message:"The image model returned a result, but its provider usage could not be saved to Settings."});
              }
              selectedModel="Cloudflare Workers AI · "+model.label;
              break;
            }catch(error){
               const providerError=error&&typeof error==="object"?error as {neurons?:unknown;tokenUsage?:ModelTokenUsage}:null;
               const errorUsage=providerError?.tokenUsage??readModelTokenUsage({});
               const errorNeurons=reportedNeurons(null,providerError?.neurons);
               try{
                 await recordTutorUsageEvent({
                   id:usageEventId,ownerId:usageOwnerId,source:"image",provider:"Cloudflare Workers AI",model:model.id,status:errorUsage.status,
                   inputTokens:errorUsage.inputTokens,outputTokens:errorUsage.outputTokens,otherTokens:errorUsage.otherTokens,
                   totalTokens:errorUsage.totalTokens,cachedInputTokens:errorUsage.cachedInputTokens,
                   billableUnits:errorNeurons,billableUnit:errorNeurons!==null?"neurons":null,durationSeconds:null
                 });
               }catch(recordError){
                 logTutorError(diagnosticId,"record failed image provider usage",recordError);
                 send({type:"warning",message:"An image model attempt could not be recorded in Settings."});
               }
              if(request.signal.aborted||(error instanceof Error&&error.name==="AbortError"))throw error;
              lastFailure=error;markModelCooldown(model.id,error);
              if(isRateLimitError(error)){
                providerRateLimited=true;await pauseCloudflareImageProvider(60_000);
                sendProgress(54,"Image service is temporarily busy",{provider:"Cloudflare Workers AI",attempt:index+1,attempts:models.length,detail:"Paused further model attempts to avoid repeated provider requests."});
                break;
              }
              if(index<models.length-1)sendProgress(Math.min(54,18+index*5),"Trying another compatible image model",{failedModel:model.label,attempt:index+1,attempts:models.length,detail:"This model could not accept the request. Trying one compatible fallback."});
            }
          }
          if(!generated){
            if(providerRateLimited)throw Object.assign(new Error("Cloudflare image generation is temporarily rate-limited. Tutor paused further model attempts to protect your credits. Retry in about 60 seconds."),{status:429});
            if(lastFailure){const failureStatus=statusOf(lastFailure);if(failureStatus===401||failureStatus===403)throw lastFailure;throw Object.assign(new Error("Cloudflare image model request failed: "+(lastFailure instanceof Error?lastFailure.message:"Check Workers AI model access and provider response.")),{status:failureStatus});}
            throw new Error("No compatible Cloudflare image model is currently available. Please retry shortly.");
          }
          request.signal.throwIfAborted();

          stage="applying Tutor watermark";
          sendProgress(82,"Finishing your image",{detail:"Applying the final visual polish"});
          const watermarked=await applyTutorWatermark(generated.buffer);
          const imageId=crypto.randomUUID();
          const filename=sanitizeFilename("Tutor-"+prompt.slice(0,30)+"-"+imageId.slice(0,8))+".png";
          const image:GeneratedImage={
            id:imageId,prompt,model:selectedModel,width:size.width,height:size.height,
            aspectRatio:size.aspectRatio,mimeType:"image/png",filename,createdAt:new Date().toISOString(),url:"/api/images/"+imageId
          };

          const dataUrl="data:image/png;base64,"+watermarked.toString("base64");
          if(incognito){
            sendProgress(100,"Your private image is ready",{detail:"Ready to view and download"});
            send({type:"complete",content:"Your image is ready.",image:{...image,url:dataUrl,dataUrl}});
          }else{
            stage="saving generated image";
            sendProgress(92,"Making your image available",{detail:"Preparing it for this conversation"});
            const assistantMessage:ChatMessage={
              id:crypto.randomUUID(),role:"assistant",content:"Your image is ready.",createdAt:new Date().toISOString(),
              images:[image]
            };
            let responseImage:GeneratedImage={...image,url:dataUrl,dataUrl};
            let savedToHistory=false;
            try{
              await withTimeout(storeGeneratedImage(image,conversationId,watermarked),15_000,"Image history storage timed out.");
              await withTimeout(appendConversationMessage(conversationId,title,assistantMessage),8_000,"Image history update timed out.");
              responseImage=image;
              savedToHistory=true;
            }catch(error){
              logTutorError(diagnosticId,"save generated image to conversation history (image remains available)",error);
              send({type:"warning",message:"Your image is ready, but chat history is temporarily unavailable. You can still view and download it here."});
            }
            sendProgress(100,"Your image is ready",{detail:savedToHistory?"Saved to this conversation":"Ready to view and download"});
            send({type:"complete",content:assistantMessage.content,image:responseImage});
          }
        }catch(error){
          if(request.signal.aborted||(error instanceof Error&&error.name==="AbortError"))return;
          const expectedRateLimit=error instanceof Error&&/rate.?limited|temporarily paused to avoid repeated provider calls|quota/.test(error.message.toLowerCase());
          if(!expectedRateLimit)logTutorError(diagnosticId,stage,error);
          const userMessage=expectedRateLimit
            ?"The image service is temporarily busy. Tutor paused extra attempts to protect your credits. Please retry after the cooldown."
            :safeTutorError(error,stage,diagnosticId);
          send({type:"error",message:userMessage,diagnosticId});
        }finally{
          try{controller.close();}catch{}
        }
      })();
    }
  });
  return new Response(stream,{
    headers:{
      "Content-Type":"text/event-stream; charset=utf-8",
      "Cache-Control":"no-store, no-cache, no-transform",
      "Connection":"keep-alive",
      "X-Accel-Buffering":"no"
    }
  });
}
