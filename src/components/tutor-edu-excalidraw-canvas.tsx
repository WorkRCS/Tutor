"use client";

import {useCallback,useEffect,useMemo,useRef,useState,type ComponentProps} from "react";
import {Excalidraw,CaptureUpdateAction,convertToExcalidrawElements,exportToCanvas,sceneCoordsToViewportCoords} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import {FileDown,Maximize2,Minimize2,PenLine} from "lucide-react";
import type {EduBoardAction,EduBoardElement,EduBoardLineElement,EduBoardStep} from "@/lib/types";

type ExcalidrawApi=Parameters<NonNullable<ComponentProps<typeof Excalidraw>["excalidrawAPI"]>>[0];
type Layout={width:number;height:number;marginX:number;contentWidth:number;contentTop:number;contentHeight:number};
type Point={x:number;y:number};
type NativeResult={skeleton:Record<string,unknown>;route:Point[];duration:number};
export type TutorEduExcalidrawBoardProps={
 steps?:EduBoardStep[];actions:EduBoardAction[];drawing?:boolean;activeStepId?:string|null;completedStepIds?:string[];
 downloading?:boolean;onDownload?:(canvasDataUrl:string)=>void;onExportError?:(message:string)=>void;onRenderError?:(message:string)=>void;title?:string
};

const DESKTOP_LAYOUT:Layout={width:1500,height:900,marginX:64,contentWidth:1372,contentTop:140,contentHeight:700};
const MOBILE_LAYOUT:Layout={width:720,height:960,marginX:34,contentWidth:652,contentTop:170,contentHeight:720};
const palette:Record<string,string>={chalk:"#26354e",cyan:"#287da8",blue:"#365f9a",yellow:"#a66b1c",green:"#2d805b",red:"#b94d5c",violet:"#7957a2"};
const paletteFill:Record<string,string>={chalk:"#f1f3f6",cyan:"#e5f3f8",blue:"#e9effb",yellow:"#fbf2df",green:"#e7f3e9",red:"#fae9e8",violet:"#f0ebf7"};
const emptyInitialData={elements:[],appState:{viewBackgroundColor:"#edf1f6"}};

function legacyFormula(value:string){
 return value.replace(/\\(?:left|right|displaystyle|text)\b/g,"").replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,"($1)/($2)").replace(/\\sqrt\s*\{([^{}]+)\}/g,"√($1)").replace(/\\times/g,"×").replace(/\\cdot/g,"·").replace(/\\pi/g,"π").replace(/\\theta/g,"θ").replace(/\\alpha/g,"α").replace(/\\beta/g,"β").replace(/\\Delta/g,"Δ").replace(/[{}]/g,"").replace(/\\/g,"").trim();
}
function legacyElements(actions:EduBoardAction[]):EduBoardElement[]{
 return actions.map(action=>{
  if(action.type==="text")return {type:"text",x:action.x,y:action.y,text:action.text,fontSize:action.size??22,color:action.color??"chalk"};
  if(action.type==="formula")return {type:"text",x:action.x,y:action.y,text:legacyFormula(action.text),fontSize:action.size??22,color:action.color??"chalk"};
  if(action.type==="rect")return {type:"rectangle",x:action.x,y:action.y,width:action.width,height:action.height,color:action.color??"chalk",fill:!!action.fill,strokeWidth:action.strokeWidth??2};
  if(action.type==="circle")return {type:"ellipse",x:action.x-action.r,y:action.y-action.r,width:action.r*2,height:action.r*2,color:action.color??"chalk",fill:!!action.fill,strokeWidth:action.width??2};
  if(action.type==="line")return {type:"line",points:[{x:action.x,y:action.y},{x:action.x2,y:action.y2}],color:action.color??"chalk",strokeWidth:action.width??2};
  if(action.type==="arrow")return {type:"arrow",points:[{x:action.x,y:action.y},{x:action.x2,y:action.y2}],color:action.color??"chalk",strokeWidth:action.width??2};
  if(action.type==="path")return {type:"line",points:action.points.map(point=>({x:point.x,y:point.y})),color:action.color??"chalk",strokeWidth:action.width??3};
  if(action.type==="dot")return {type:"ellipse",x:action.x-8,y:action.y-8,width:16,height:16,label:action.label,color:action.color??"cyan",fill:true};
  return {type:"ellipse",x:0,y:0,width:16,height:16,color:"cyan",fill:true};
 });
}
function pageElements(step:EduBoardStep):EduBoardElement[]{return step.elements?.length?step.elements:legacyElements(step.actions??[]);}
function mappedPoint(x:number,y:number,pageTop:number,layout:Layout):Point{
 return {x:layout.marginX+Math.max(0,Math.min(1000,x))/1000*layout.contentWidth,y:pageTop+layout.contentTop+Math.max(0,Math.min(1000,y))/1000*layout.contentHeight};
}
function pageSkeletons(step:EduBoardStep,index:number,layout:Layout){
 const y=index*(layout.height+160);
 const rules=Array.from({length:Math.floor((layout.height-170)/34)},(_,line)=>({
  type:"line",x:38,y:y+128+line*34,width:layout.width-76,height:1,
  points:[[0,0],[layout.width-76,0]],strokeColor:"#e8edf4",strokeWidth:1,roughness:0,locked:true
 }));
 return [
  {type:"rectangle",x:0,y,width:layout.width,height:layout.height,strokeColor:"#d7dfe9",backgroundColor:"#fffefb",fillStyle:"solid",strokeWidth:1,roughness:0,locked:true},
  {type:"line",x:92,y:y+112,width:1,height:layout.height-142,points:[[0,0],[0,layout.height-142]],strokeColor:"#f0d8d8",strokeWidth:1,roughness:0,locked:true},
  ...rules,
  {type:"text",x:48,y:y+34,text:step.caption||"Lesson concept "+(index+1),fontSize:32,fontFamily:1,strokeColor:"#2d4264",locked:true},
  {type:"line",x:42,y:y+103,width:layout.width-84,height:1,points:[[0,0],[layout.width-84,0]],strokeColor:"#d6e2ef",strokeWidth:1,roughness:0,locked:true}
 ];
}
function durationFor(route:Point[]){
 let distance=0;for(let index=1;index<route.length;index++)distance+=Math.hypot(route[index].x-route[index-1].x,route[index].y-route[index-1].y);
 return Math.max(24,Math.min(110,25+distance/5.5));
}
function strokePart(a:Point,b:Point,color:string,width:number,arrow=false,label?:string):NativeResult{
 const left=Math.min(a.x,b.x),top=Math.min(a.y,b.y);
 const skeleton:Record<string,unknown>={
  type:arrow?"arrow":"line",x:left,y:top,width:Math.max(1,Math.abs(b.x-a.x)),height:Math.max(1,Math.abs(b.y-a.y)),
  points:[[a.x-left,a.y-top],[b.x-left,b.y-top]],strokeColor:color,strokeWidth:width,roughness:.65
 };
 if(arrow)skeleton.endArrowhead="arrow";
 if(label)skeleton.label={text:label,fontSize:15,fontFamily:1};
 const route=[a,b];return {skeleton,route,duration:durationFor(route)};
}
function lineParts(item:EduBoardLineElement|Extract<EduBoardElement,{type:"arrow"}>,pageTop:number,layout:Layout):NativeResult[]{
 const points=item.points.map(point=>mappedPoint(point.x,point.y,pageTop,layout));
 return points.slice(1).map((point,index)=>strokePart(points[index],point,palette[item.color??"chalk"]??palette.chalk,item.strokeWidth??2,item.type==="arrow"&&index===points.length-2,index===points.length-2?item.label:undefined));
}
function textParts(text:string,origin:Point,fontSize:number,color:string,maxWidth:number):NativeResult[]{
 const maxChars=Math.max(10,Math.min(110,Math.floor(maxWidth/(fontSize*.56))));
 const lines:string[]=[];
 for(const paragraph of text.split(/\r?\n/)){
  const words=paragraph.split(/\s+/).filter(Boolean);let current="";
  for(const word of words){
   if(current&&current.length+word.length+1>maxChars){lines.push(current);current="";}
   if(word.length>maxChars){
    if(current){lines.push(current);current="";}
    for(let offset=0;offset<word.length;offset+=maxChars)lines.push(word.slice(offset,offset+maxChars));
   }else current=[current,word].filter(Boolean).join(" ");
  }
  if(current)lines.push(current);
 }
 const result:NativeResult[]=[];
 lines.forEach((line,lineIndex)=>{
  const lineY=origin.y+lineIndex*fontSize*1.45;
  for(let offset=0;offset<line.length;offset+=4){
   const chunk=line.slice(offset,offset+4),start={x:origin.x+offset*fontSize*.55,y:lineY};
   const end={x:start.x+Math.max(12,chunk.length*fontSize*.55),y:start.y};
   result.push({skeleton:{type:"text",x:start.x,y:start.y,text:chunk,fontSize,fontFamily:1,strokeColor:color,roughness:1},route:[start,end],duration:durationFor([start,end])});
  }
 });
 return result;
}
function shapeParts(item:Extract<EduBoardElement,{type:"rectangle"|"ellipse"|"diamond"}>,pageTop:number,layout:Layout):NativeResult[]{
 const origin=mappedPoint(item.x,item.y,pageTop,layout);
 const width=item.width/1000*layout.contentWidth,height=item.height/1000*layout.contentHeight;
 const color=palette[item.color??"chalk"]??palette.chalk;
 const result:NativeResult[]=[];
 if(item.fill){
  const fillColor=paletteFill[item.fillColor??item.color??"blue"]??paletteFill.blue;
  result.push({skeleton:{type:item.type,x:origin.x,y:origin.y,width,height,strokeColor:fillColor,backgroundColor:fillColor,fillStyle:"solid",strokeWidth:1,roughness:0,opacity:35},route:[],duration:0});
 }
 let points:Point[];
 if(item.type==="ellipse"){
  const centerX=origin.x+width/2,centerY=origin.y+height/2;
  points=Array.from({length:33},(_,index)=>({x:centerX+Math.cos(index/32*Math.PI*2)*width/2,y:centerY+Math.sin(index/32*Math.PI*2)*height/2}));
 }else if(item.type==="diamond"){
  points=[{x:origin.x+width/2,y:origin.y},{x:origin.x+width,y:origin.y+height/2},{x:origin.x+width/2,y:origin.y+height},{x:origin.x,y:origin.y+height/2},{x:origin.x+width/2,y:origin.y}];
 }else{
  points=[origin,{x:origin.x+width,y:origin.y},{x:origin.x+width,y:origin.y+height},{x:origin.x,y:origin.y+height},origin];
 }
 for(let index=1;index<points.length;index++)result.push(strokePart(points[index-1],points[index],color,item.strokeWidth??2));
 if(item.label){
  const labelWidth=item.label.length*9;
  const labelOrigin={x:origin.x+width/2-labelWidth/2,y:origin.y+height/2-9};
  result.push(...textParts(item.label,labelOrigin,18,color,Math.max(24,width-20)));
 }
 return result;
}
function nativeParts(item:EduBoardElement,pageTop:number,layout:Layout):NativeResult[]{
 if(item.type==="line"||item.type==="arrow")return lineParts(item,pageTop,layout);
 if(item.type==="text"){
  const origin=mappedPoint(item.x,item.y,pageTop,layout),size=item.fontSize??24,color=palette[item.color??"chalk"]??palette.chalk;
  return textParts(item.text,origin,size,color,layout.marginX+layout.contentWidth-origin.x-16);
 }
 return shapeParts(item,pageTop,layout);
}
function convertNative<T extends object>(elements:T[]){return convertToExcalidrawElements(elements as never,{regenerateIds:true});}
function appendNative(api:ExcalidrawApi,elements:ReturnType<typeof convertNative>){
 if(elements.length)api.updateScene({elements:[...api.getSceneElements(),...elements],captureUpdate:CaptureUpdateAction.EVENTUALLY});
}

export default function TutorEduExcalidrawBoard({steps=[],actions,drawing=false,activeStepId=null,completedStepIds=[],downloading=false,onDownload,onExportError,onRenderError,title="Teaching board"}:TutorEduExcalidrawBoardProps){
 const [apiReady,setApiReady]=useState(false),[mobile,setMobile]=useState(false),[layoutReady,setLayoutReady]=useState(false),[expanded,setExpanded]=useState(false),[renderedCount,setRenderedCount]=useState(0);
 const boardRef=useRef<HTMLElement|null>(null),penRef=useRef<HTMLDivElement|null>(null),apiRef=useRef<ExcalidrawApi|null>(null);
 const renderedRef=useRef(new Set<string>()),queueRef=useRef<Promise<void>>(Promise.resolve()),lastPenRef=useRef<Point|null>(null);
 const visibleSteps=useMemo(()=>steps.length?steps:(actions.length?[{id:"legacy",caption:"Saved lesson",narration:"",actions}]:[]),[steps,actions]);
 const layout=mobile?MOBILE_LAYOUT:DESKTOP_LAYOUT;
 const attachApi=useCallback((api:ExcalidrawApi)=>{apiRef.current=api;setApiReady(true);},[]);
 useEffect(()=>{
  const element=boardRef.current;if(!element)return;
  const observer=new ResizeObserver(observations=>{
   const width=observations[0]?.contentRect.width??element.getBoundingClientRect().width;
   if(renderedRef.current.size===0)setMobile(width<680);
   setLayoutReady(true);
  });
  observer.observe(element);return()=>observer.disconnect();
 },[]);
 const animatePen=useCallback((route:Point[],api:ExcalidrawApi,duration:number)=>{
  const pen=penRef.current;if(!pen||!route.length)return Promise.resolve();
  const points=[...(lastPenRef.current?[lastPenRef.current]:[]),...route],lengths:number[]=[];let total=0;
  for(let index=1;index<points.length;index++){const length=Math.hypot(points[index].x-points[index-1].x,points[index].y-points[index-1].y);lengths.push(length);total+=length;}
  total=Math.max(1,total);pen.style.opacity="1";
  return new Promise<void>(resolve=>{
   let start=0;
   const frame=(time:number)=>{
    if(!penRef.current){resolve();return;}
    if(!start)start=time;
    const progress=Math.min(1,(time-start)/duration),travel=total*(1-Math.pow(1-progress,3));
    let left=travel,pos=points[points.length-1];
    for(let index=0;index<lengths.length;index++){
     if(left<=lengths[index]||index===lengths.length-1){
      const part=lengths[index]===0?1:Math.min(1,left/lengths[index]);
      pos={x:points[index].x+(points[index+1].x-points[index].x)*part,y:points[index].y+(points[index+1].y-points[index].y)*part};break;
     }
     left-=lengths[index];
    }
    const state=api.getAppState(),view=sceneCoordsToViewportCoords({sceneX:pos.x,sceneY:pos.y},state);
    penRef.current.style.left=(view.x-state.offsetLeft)+"px";penRef.current.style.top=(view.y-state.offsetTop)+"px";
    if(progress<1)window.requestAnimationFrame(frame);else{lastPenRef.current=route[route.length-1];resolve();}
   };
   window.requestAnimationFrame(frame);
  });
 },[]);
 const renderStep=useCallback(async(step:EduBoardStep,index:number,animate:boolean)=>{
  const api=apiRef.current;if(!api||renderedRef.current.has(step.id))return;
  renderedRef.current.add(step.id);
  const pageTop=index*(layout.height+160),frame=convertNative(pageSkeletons(step,index,layout));
  appendNative(api,frame);
  if(frame[0])api.scrollToContent(frame[0],{fitToContent:true,animate:true,duration:520});
  lastPenRef.current={x:layout.marginX+24,y:pageTop+layout.contentTop-18};
  for(const item of pageElements(step))for(const part of nativeParts(item,pageTop,layout)){
   if(part.route.length&&animate)await animatePen(part.route,api,part.duration);
   if(penRef.current&&part.route.length&&!animate)penRef.current.style.opacity="0";
   appendNative(api,convertNative([part.skeleton]));
  }
  if(penRef.current)penRef.current.style.opacity="0";
  setRenderedCount(renderedRef.current.size);
 },[layout,animatePen]);
 useEffect(()=>{
  if(!apiReady||!layoutReady||!activeStepId)return;
  const index=visibleSteps.findIndex(step=>step.id===activeStepId);
  if(index<0||renderedRef.current.has(activeStepId))return;
  const step=visibleSteps[index];
  queueRef.current=queueRef.current.then(()=>renderStep(step,index,true)).catch(error=>{renderedRef.current.delete(step.id);if(penRef.current)penRef.current.style.opacity="0";onRenderError?.(error instanceof Error?error.message:"The Excalidraw page could not be drawn.");});
 },[apiReady,layoutReady,activeStepId,visibleSteps,renderStep,onRenderError]);
 useEffect(()=>{
  if(!apiReady||!layoutReady||drawing||activeStepId||!visibleSteps.length)return;
  const pending=visibleSteps.map((step,index)=>({step,index})).filter(item=>!renderedRef.current.has(item.step.id));
  if(!pending.length)return;
  queueRef.current=queueRef.current.then(async()=>{
   for(const item of pending)await renderStep(item.step,item.index,false);
   const api=apiRef.current,elements=api?.getSceneElements()??[];
   if(api&&elements.length)api.scrollToContent(elements,{fitToContent:true,animate:true,duration:520});
  }).catch(error=>onRenderError?.(error instanceof Error?error.message:"The saved Excalidraw scene could not be restored."));
 },[apiReady,layoutReady,drawing,activeStepId,visibleSteps,renderStep,onRenderError]);
 const handleDownload=useCallback(async()=>{
  const api=apiRef.current;
  if(!api||!onDownload){onExportError?.("The Excalidraw scene is not ready to export yet.");return;}
  try{
   const elements=api.getSceneElements();
   if(!elements.length){onExportError?.("There is no lesson drawing to export yet.");return;}
   const appState=api.getAppState();
   const canvas=await exportToCanvas({elements,appState:{...appState,exportBackground:true,exportWithDarkMode:true},files:api.getFiles(),exportPadding:42});
   onDownload(canvas.toDataURL("image/png"));
  }catch(error){onExportError?.(error instanceof Error?error.message:"The full teaching canvas could not be exported.");}
 },[onDownload,onExportError]);
 const isLive=!!drawing||!!activeStepId,actionCount=visibleSteps.reduce((sum,step)=>sum+pageElements(step).length,0);
 return (
  <section ref={boardRef} className={"tutor-edu-board tutor-edu-excalidraw-board"+(expanded?" is-expanded":"")} aria-label={title} data-animation-duration={drawing?Math.min(actionCount*120,9000):0}>
   <div className="tutor-edu-board-topbar tutor-edu-excalidraw-topbar">
    <div className="tutor-edu-board-heading"><span className={"tutor-edu-board-live-dot"+(isLive?" is-live":"")}/><span>{title}</span></div>
    <div className="tutor-edu-board-actions">
     <span className={"tutor-edu-board-status"+(isLive?" is-writing":"")}>{isLive?"Writing and explaining":renderedCount?"Lesson board ready":"Waiting for the lesson"}</span>
     <button type="button" onClick={()=>void handleDownload()} disabled={!onDownload||downloading||isLive||!renderedCount} aria-label="Download lesson canvas PDF" title="Download canvas PDF">{downloading?<span className="tutor-edu-board-spinner"/>:<FileDown size={14}/>}</button>
     <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?"Exit full screen":"Expand canvas"} title={expanded?"Exit full screen":"Expand canvas"}>{expanded?<Minimize2 size={14}/>:<Maximize2 size={14}/>}</button>
    </div>
   </div>
   <div className="tutor-edu-excalidraw-stage">
    <Excalidraw excalidrawAPI={attachApi} initialData={emptyInitialData} theme="light" gridModeEnabled={false} viewModeEnabled={true} autoFocus={false} UIOptions={{canvasActions:{changeViewBackgroundColor:false,clearCanvas:false,export:false,loadScene:false,saveAsImage:false,saveToActiveFile:false,toggleTheme:false}}}/>
    <div ref={penRef} className="tutor-edu-excalidraw-pen" aria-hidden="true"><PenLine size={20}/></div>
    {!apiReady&&<div className="tutor-edu-excalidraw-loading">Starting the interactive teaching canvas…</div>}
   </div>
   <div className="tutor-edu-board-foot"><span>{visibleSteps.length?visibleSteps.length+" concept page(s)":"Ready for the lesson"}</span><span>AI-written lesson · read-only notebook</span></div>
  </section>
 );
}
