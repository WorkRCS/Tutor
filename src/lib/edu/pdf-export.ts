"use client";

import {toJpeg} from "html-to-image";

type ExportInput={question:string;answerElement:HTMLElement;title?:string;canvasOnly?:boolean;canvasDataUrl?:string};

const A4_WIDTH=595.28,A4_HEIGHT=841.89,PIXEL_WIDTH=1240,PIXEL_HEIGHT=Math.round(PIXEL_WIDTH*A4_HEIGHT/A4_WIDTH);
const encoder=new TextEncoder();
function concatBytes(parts:Uint8Array[]){
  const total=parts.reduce((sum,part)=>sum+part.length,0),output=new Uint8Array(total);
  let offset=0;for(const part of parts){output.set(part,offset);offset+=part.length;}
  return output;
}
function ascii(value:string){return encoder.encode(value);}
function base64Bytes(value:string){
  const raw=atob(value),bytes=new Uint8Array(raw.length);
  for(let index=0;index<raw.length;index++)bytes[index]=raw.charCodeAt(index);
  return bytes;
}
async function imageFromDataUrl(url:string){
  const image=new Image();image.decoding="sync";
  await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error("The lesson preview could not be rendered."));image.src=url;});
  return image;
}
function buildPdf(pages:Uint8Array[]){
  const objects:Uint8Array[]=[];
  const pageIds=pages.map((_,index)=>3+index*3);
  objects.push(ascii("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"));
  objects.push(ascii("2 0 obj\n<< /Type /Pages /Count "+pages.length+" /Kids ["+pageIds.map(id=>id+" 0 R").join(" ")+"] >>\nendobj\n"));
  pages.forEach((jpeg,index)=>{
    const pageId=pageIds[index],contentId=pageId+1,imageId=pageId+2;
    objects.push(ascii(pageId+" 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+A4_WIDTH+" "+A4_HEIGHT+"] /Resources << /XObject << /Im0 "+imageId+" 0 R >> >> /Contents "+contentId+" 0 R >>\nendobj\n"));
    const stream="q\n"+A4_WIDTH+" 0 0 "+A4_HEIGHT+" 0 0 cm\n/Im0 Do\nQ";
    const streamBytes=ascii(stream);
    objects.push(concatBytes([ascii(contentId+" 0 obj\n<< /Length "+streamBytes.length+" >>\nstream\n"),streamBytes,ascii("\nendstream\nendobj\n")]));
    objects.push(concatBytes([
      ascii(imageId+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+PIXEL_WIDTH+" /Height "+PIXEL_HEIGHT+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n"),
      jpeg,ascii("\nendstream\nendobj\n")
    ]));
  });
  const header=ascii("%PDF-1.4\n%TutorEdu\n"),parts:Uint8Array[]=[header],offsets=[0];
  let offset=header.length;
  objects.forEach(object=>{offsets.push(offset);parts.push(object);offset+=object.length;});
  const xrefOffset=offset;
  let xref="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
  for(let index=1;index<offsets.length;index++)xref+=String(offsets[index]).padStart(10,"0")+" 00000 n \n";
  parts.push(ascii(xref+"trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xrefOffset+"\n%%EOF"));
  return new Blob([concatBytes(parts)],{type:"application/pdf"});
}

export async function downloadEduLessonPdf({question,answerElement,title="Tutor Edu Lesson",canvasOnly=false,canvasDataUrl}:ExportInput){
  await document.fonts.ready;
  const now=new Date();
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const stamp=new Intl.DateTimeFormat("en-IN",{dateStyle:"full",timeStyle:"short",timeZone}).format(now)+" · "+timeZone;
  const stage=document.createElement("div");
  stage.style.cssText="position:fixed;left:-100000px;top:0;width:800px;z-index:-1;pointer-events:none;";
  stage.setAttribute("aria-hidden","true");
  const wrapper=document.createElement("article");
  wrapper.className="tutor-edu-pdf-export";
  wrapper.style.cssText="width:800px;box-sizing:border-box;padding:42px 46px 50px;background:#fff;color:#17243a;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;";
  const header=document.createElement("header");
  header.style.cssText="display:flex;justify-content:space-between;align-items:flex-start;gap:20px;border-bottom:2px solid #24364c;padding-bottom:17px;margin-bottom:24px;";
  const titleNode=document.createElement("div");
  titleNode.textContent=title;
  titleNode.style.cssText="font-size:23px;font-weight:700;letter-spacing:-.4px;color:#17243a;";
  const dateNode=document.createElement("div");
  dateNode.textContent=stamp;
  dateNode.style.cssText="max-width:330px;text-align:right;font-size:10px;line-height:1.55;color:#53647a;";
  header.append(titleNode,dateNode);
  const questionHeading=document.createElement("h2");
  questionHeading.textContent="Student question";
  questionHeading.style.cssText="margin:0 0 8px;font-size:15px;color:#24364c;";
  const questionNode=document.createElement("p");
  questionNode.textContent=question;
  questionNode.style.cssText="white-space:pre-wrap;margin:0 0 24px;padding:14px 16px;border:1px solid #dbe3ed;border-radius:11px;background:#f5f8fc;color:#17243a;";
  const answerHeading=document.createElement("h2");
  answerHeading.textContent=canvasOnly?"Teacher’s lesson canvas":"Teacher explanation";
  answerHeading.style.cssText="margin:0 0 12px;font-size:15px;color:#24364c;";
  const clone=answerElement.cloneNode(true) as HTMLElement;
  clone.style.cssText+=";display:block;width:100%;max-width:none;overflow:visible;background:#fff;color:#17243a;padding:0;margin:0;border:0;box-shadow:none;";
  clone.querySelectorAll("button,[data-no-export='true'],.tutor-edu-message-actions").forEach(node=>node.remove());
  clone.querySelectorAll<HTMLElement>("*").forEach(node=>{
    node.style.setProperty("max-width","100%","important");
    node.style.setProperty("overflow","visible","important");
    node.style.setProperty("box-shadow","none","important");
    if(!node.closest(".tutor-edu-board"))node.style.setProperty("color","#17243a","important");
  });
  clone.querySelectorAll<HTMLElement>(".tutor-edu-board,.tutor-edu-excalidraw-stage,.tutor-edu-excalidraw-stage .excalidraw").forEach(node=>{
    node.style.setProperty("background","#f1f4f8","important");
    node.style.setProperty("border-color","#d7e0e9","important");
  });
  clone.querySelectorAll<HTMLElement>(".tutor-edu-board-topbar,.tutor-edu-board-foot,.tutor-edu-excalidraw-topbar").forEach(node=>{
    node.style.setProperty("background","#ffffff","important");
    node.style.setProperty("color","#24364c","important");
  });
  const canvasStage=clone.querySelector<HTMLElement>(".tutor-edu-excalidraw-stage");
  if(canvasStage&&canvasDataUrl){
    const image=document.createElement("img");
    image.src=canvasDataUrl;
    image.alt="AI-generated lesson notebook";
    image.style.cssText="display:block;width:100%;height:auto;object-fit:contain;background:#fffefb;";
    canvasStage.replaceChildren(image);
    canvasStage.style.cssText+=";height:auto;min-height:0;overflow:visible;background:#f1f4f8;";
  }
  const style=document.createElement("style");
  style.textContent=".tutor-edu-pdf-export *{box-sizing:border-box}.tutor-edu-pdf-export p,.tutor-edu-pdf-export li{color:#17243a!important}.tutor-edu-pdf-export pre{white-space:pre-wrap!important;word-break:break-word!important;background:#f2f5f9!important;color:#17243a!important}.tutor-edu-pdf-export table{border-collapse:collapse!important;width:100%!important}.tutor-edu-pdf-export th,.tutor-edu-pdf-export td{border:1px solid #d7e0ea!important;padding:7px!important;color:#17243a!important}.tutor-edu-pdf-export .tutor-edu-excalidraw-stage{background:#f1f4f8!important;height:auto!important;min-height:0!important}.tutor-edu-pdf-export .tutor-edu-excalidraw-stage img{display:block;width:100%;height:auto;object-fit:contain}.tutor-edu-pdf-export .tutor-edu-board{break-inside:avoid;border:1px solid #d6dfeb!important;border-radius:12px!important}.tutor-edu-pdf-export .tutor-edu-board-topbar,.tutor-edu-pdf-export .tutor-edu-board-foot{break-inside:avoid}";
  wrapper.append(style,header);
  if(!canvasOnly)wrapper.append(questionHeading,questionNode);
  wrapper.append(answerHeading,clone);
  stage.appendChild(wrapper);document.body.appendChild(stage);
  try{
    const board=answerElement.matches(".tutor-edu-board")?answerElement:answerElement.querySelector<HTMLElement>(".tutor-edu-board");
    const animationDuration=Number(board?.dataset.animationDuration??0);
    if(animationDuration>0)await new Promise(resolve=>window.setTimeout(resolve,Math.min(animationDuration,8500)+100));
    await Promise.all(Array.from(wrapper.querySelectorAll("img")).map(image=>(image as HTMLImageElement).decode().catch(()=>undefined)));
    const dataUrl=await toJpeg(wrapper,{quality:.96,pixelRatio:2,backgroundColor:"#fff",cacheBust:true,width:800});
    const image=await imageFromDataUrl(dataUrl);
    const scale=PIXEL_WIDTH/image.naturalWidth;
    const scaledHeight=Math.ceil(image.naturalHeight*scale);
    const pageCount=Math.max(1,Math.ceil(scaledHeight/PIXEL_HEIGHT));
    const pages:Uint8Array[]=[];
    for(let index=0;index<pageCount;index++){
      const canvas=document.createElement("canvas");canvas.width=PIXEL_WIDTH;canvas.height=PIXEL_HEIGHT;
      const context=canvas.getContext("2d");if(!context)throw new Error("Could not prepare the PDF pages.");
      context.fillStyle="#fff";context.fillRect(0,0,PIXEL_WIDTH,PIXEL_HEIGHT);
      const sourceY=index*PIXEL_HEIGHT/scale;
      const sourceHeight=Math.min(PIXEL_HEIGHT/scale,image.naturalHeight-sourceY);
      context.drawImage(image,0,sourceY,image.naturalWidth,sourceHeight,0,0,PIXEL_WIDTH,sourceHeight*scale);
      const pageUrl=canvas.toDataURL("image/jpeg",.9);
      pages.push(base64Bytes(pageUrl.slice(pageUrl.indexOf(",")+1)));
    }
    const pdf=buildPdf(pages),fileUrl=URL.createObjectURL(pdf);
    const safeDate=now.toISOString().replace(/[:.]/g,"-").slice(0,19);
    const link=document.createElement("a");link.href=fileUrl;link.download="Tutor-Edu-"+(canvasOnly?"Canvas":"Lesson")+"-"+safeDate+".pdf";
    document.body.appendChild(link);link.click();link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(fileUrl),30_000);
  }finally{stage.remove();}
}
