"use client";

import {useCallback,useEffect,useMemo,useRef,useState,type ComponentProps} from "react";
import {Excalidraw,CaptureUpdateAction,convertToExcalidrawElements,sceneCoordsToViewportCoords} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import {FileDown,Maximize2,Minimize2,PenLine} from "lucide-react";
import type {EduBoardAction,EduBoardElement,EduBoardStep} from "@/lib/types";

type ExcalidrawApi=Parameters<NonNullable<ComponentProps<typeof Excalidraw>["excalidrawAPI"]>>[0];
type Layout={width:number;height:number;marginX:number;contentWidth:number;contentTop:number;contentHeight:number};
type Point={x:number;y:number};
type NativeResult={skeleton:Record<string,unknown>;route:Point[]};
export type TutorEduExcalidrawBoardProps={steps?:EduBoardStep[];actions:EduBoardAction[];drawing?:boolean;activeStepId?:string|null;completedStepIds?:string[];downloading?:boolean;onDownload?:()=>void;title?:string};

const DESKTOP_LAYOUT:Layout={width:1500,height:900,marginX:64,contentWidth:1372,contentTop:140,contentHeight:700};
const MOBILE_LAYOUT:Layout={width:720,height:960,marginX:34,contentWidth:652,contentTop:170,contentHeight:720};
const palette:Record<string,string>={chalk:"#edf4ff",cyan:"#79d9ff",blue:"#78aaff",yellow:"#ffd36e",green:"#9ce7ad",red:"#ff9b9b",violet:"#c2adff"};
const paletteFill:Record<string,string>={chalk:"#31405a",cyan:"#143c4c",blue:"#1a365b",yellow:"#50401f",green:"#1b4130",red:"#4a252d",violet:"#3a2e58"};
const emptyInitialData={elements:[],appState:{viewBackgroundColor:"#0b1424"}};

function legacyFormula(value:string){
 return value.replace(/\\(?:left|right|displaystyle|text)\b/g,"").replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,"($1)/($2)").replace(/\\sqrt\s*\{([^{}]+)\}/g,"√($1)").replace(/\\times/g,"×").replace(/\\cdot/g,"·").replace(/\\pi/g,"π").replace(/\\theta/g,"θ").replace(/\\alpha/g,"α").replace(/\\beta/g,"β").replace(/\\Delta/g,"Δ").replace(/[{}]/g,"").replace(/\\/g,"").trim();
}
function legacyElements(actions:EduBoardAction[]):EduBoardElement[]{
 return actions.map(action=>{
  if(action.type==="text"||action.type==="formula")return {type:"text",x:action.x,y:action.y,text:action.type==="formula"?legacyFormula(action.text):action.text,fontSize:action.size??22,color:action.color??"chalk"};
  if(action.type==="rect")return {type:"rectangle",x:action.x,y:action.y,width:action.width,height:action.height,color:action.color??"chalk",fill:!!action.fill,strokeWidth:action.strokeWidth??2};
  if(action.type==="circle")return {type:"ellipse",x:action.x-action.r,y:action.y-action.r,width:action.r*2,height:action.r*2,color:action.color??"chalk",fill:!!action.fill,strokeWidth:action.width??2};
  if(action.type==="line"||action.type==="arrow")return {type:action.type,points:[{x:action.x,y:action.y},{x:action.x2,y:action.y2}],color:action.color??"chalk",strokeWidth:action.width??2};
  if(action.type==="path")return {type:"line",points:action.points.map(point=>({x:point.x,y:point.y})),color:action.color??"chalk",strokeWidth:action.width??3};
  return {type:"ellipse",x:action.x-8,y:action.y-8,width:16,height:16,label:action.label,color:action.color??"cyan",fill:true};
 });
}
function pageElements(step:EduBoardStep):EduBoardElement[]{if(step.elements&&step.elements.length)return step.elements;return legacyElements(step.actions??[]);}
function mappedPoint(x:number,y:number,pageTop:number,layout:Layout):Point{
 return {x:layout.marginX+Math.max(0,Math.min(1000,x))/1000*layout.contentWidth,y:pageTop+layout.contentTop+Math.max(0,Math.min(1000,y))/1000*layout.contentHeight};
}
function pageSkeletons(step:EduBoardStep,index:number,layout:Layout){
 const y=index*(layout.height+160);
 return [
  {type:"rectangle",x:0,y,width:layout.width,height:layout.height,strokeColor:"#506887",backgroundColor:"#101c30",fillStyle:"solid",strokeWidth:2,roughness:0,locked:true},
  {type:"text",x:44,y:y+35,text:step.caption||"Lesson concept "+(index+1),fontSize:26,fontFamily:1,strokeColor:"#86d6ff",locked:true},
  {type:"line",x:42,y:y+96,width:layout.width-84,height:1,points:[[0,0],[layout.width-84,0]],strokeColor:"#3c5879",strokeWidth:1,roughness:0,locked:true}
 ];
}
function lineSegment(item:EduBoardElement,a:Point,b:Point,last:boolean):NativeResult{
 const left=Math.min(a.x,b.x),top=Math.min(a.y,b.y),width=Math.max(1,Math.abs(b.x-a.x)),height=Math.max(1,Math.abs(b.y-a.y));
 const skeleton:Record<string,unknown>={type:item.type==="arrow"&&last?"arrow":"line",x:left,y:top,width,height,points:[[a.x-left,a.y-top],[b.x-left,b.y-top]],strokeColor:palette[item.color??"chalk"]??palette.chalk,strokeWidth:item.strokeWidth??2,roughness:.5};
 if(item.type==="arrow"&&last)skeleton.endArrowhead="arrow";
 if(item.label&&last)skeleton.label={text:item.label,fontSize:15,fontFamily:1};
 return {skeleton,route:[a,b]};
}
function nativeParts(item:EduBoardElement,pageTop:number,layout:Layout):NativeResult[]{
 if(item.type==="line"||item.type==="arrow"){
  const points=item.points.map(point=>mappedPoint(point.x,point.y,pageTop,layout));
  return points.slice(1).map((point,index)=>lineSegment(item,points[index],point,index===points.length-2));
 }
 const color=palette[item.color??"chalk"]??palette.chalk;
 if(item.type==="text"){
  const size=item.fontSize??22;
  const lines=item.text.split(/\r?\n/);
  const result:NativeResult[]=[];
  lines.forEach((line,lineIndex)=>{
   const words=line.split(/\s+/).filter(Boolean);let chunks:string[]=[],current="";
   for(const word of words){
    if(current&&current.length+word.length+1>18){chunks.push(current);current="";}
    if(word.length>22){
     if(current){chunks.push(current);current="";}
     for(let offset=0;offset<word.length;offset+=18)chunks.push(word.slice(offset,offset+18));
    }else current=[current,word].filter(Boolean).join(" ");
   }
   if(current)chunks.push(current);
   if(!chunks.length)chunks=[" "];
   let offset=0;
   chunks.forEach(chunk=>{
    const point=mappedPoint(item.x,item.y+lineIndex*size*1.55,pageTop,layout);
    const start={x:point.x+offset,y:point.y};
    result.push({skeleton:{type:"text",x:start.x,y:start.y,text:chunk,fontSize:size,fontFamily:1,strokeColor:color,roughness:1},route:[start,{x:start.x+Math.max(25,Math.min(450,chunk.length*size*.53)),y:start.y}]});
    offset+=chunk.length*size*.55;
   });
  });
  return result;
 }
 const origin=mappedPoint(item.x,item.y,pageTop,layout),width=Math.max(8,item.width/1000*layout.contentWidth),height=Math.max(8,item.height/1000*layout.contentHeight);
 const skeleton:Record<string,unknown>={type:item.type,x:origin.x,y:origin.y,width,height,strokeColor:color,backgroundColor:item.fill?(paletteFill[item.fillColor??item.color??"blue"]??paletteFill.blue):"transparent",fillStyle:"solid",strokeWidth:item.strokeWidth??2,roughness:1};
 if(item.label)skeleton.label={text:item.label,fontSize:18,fontFamily:1};
 return [{skeleton,route:[origin,{x:origin.x+width,y:origin.y},{x:origin.x+width,y:origin.y+height},{x:origin.x,y:origin.y+height},origin]}];
}
function convertNative(elements:Record<string,unknown>[]){
 return convertToExcalidrawElements(elements as never,{regenerateIds:true});
}
function appendNative(api:ExcalidrawApi,elements:ReturnType<typeof convertNative>){
 if(elements.length)api.updateScene({elements:[...api.getSceneElements(),...elements],captureUpdate:CaptureUpdateAction.EVENTUALLY});
}

export default function TutorEduExcalidrawBoard({steps=[],actions,drawing=false,activeStepId=null,downloading=false,onDownload,title="Teaching board"}:TutorEduExcalidrawBoardProps){
 const [apiReady,setApiReady]=useState(false),[mobile,setMobile]=useState(false),[layoutReady,setLayoutReady]=useState(false),[expanded,setExpanded]=useState(false),[renderedCount,setRenderedCount]=useState(0);
 const boardRef=useRef<HTMLElement|null>(null),stageRef=useRef<HTMLDivElement|null>(null),penRef=useRef<HTMLDivElement|null>(null);
 const apiRef=useRef<ExcalidrawApi|null>(null),renderedRef=useRef(new Set<string>()),queueRef=useRef<Promise<void>>(Promise.resolve()),lastPenRef=useRef<Point|null>(null);
 const visibleSteps=useMemo(()=>steps.length?steps:(actions.length?[{id:"legacy",caption:"Saved lesson",narration:"",actions}]:[]),[steps,actions]);
 const layout=mobile?MOBILE_LAYOUT:DESKTOP_LAYOUT;
 const attachApi=useCallback((api:ExcalidrawApi)=>{apiRef.current=api;setApiReady(true);},[]);
 useEffect(()=>{
  const element=boardRef.current;if(!element)return;
  const observer=new ResizeObserver(entries=>{const width=entries[0]?.contentRect.width??element.getBoundingClientRect().width;if(renderedRef.current.size===0)setMobile(width<680);setLayoutReady(true);});
  observer.observe(element);return()=>observer.disconnect();
 },[]);
 const animatePen=useCallback((route:Point[],api:ExcalidrawApi,duration:number)=>{
  const pen=penRef.current;if(!pen||!route.length)return Promise.resolve();
  const points=[...(lastPenRef.current?[lastPenRef.current]:[]),...route],lengths:number[]=[];
  let total=0;
  for(let i=1;i<points.length;i++){const len=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);lengths.push(len);total+=len;}
  total=Math.max(1,total);pen.style.opacity="1";
  return new Promise<void>(resolve=>{
   let start=0;
   const frame=(time:number)=>{
    if(!start)start=time;
    const progress=Math.min(1,(time-start)/duration),travel=total*(1-Math.pow(1-progress,3));
    let left=travel,pos=points[points.length-1];
    for(let i=0;i<lengths.length;i++){
     if(left<=lengths[i]||i===lengths.length-1){const part=lengths[i]===0?1:Math.min(1,left/lengths[i]);pos={x:points[i].x+(points[i+1].x-points[i].x)*part,y:points[i].y+(points[i+1].y-points[i].y)*part};break;}
     left-=lengths[i];
    }
    const state=api.getAppState(),view=sceneCoordsToViewportCoords({sceneX:pos.x,sceneY:pos.y},state);
    pen.style.left=(view.x-state.offsetLeft)+"px";pen.style.top=(view.y-state.offsetTop)+"px";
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
   if(animate)await animatePen(part.route,api,item.type==="line"||item.type==="arrow"?155:220);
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
  queueRef.current=queueRef.current.then(()=>renderStep(step,index,true)).catch(()=>{renderedRef.current.delete(step.id);if(penRef.current)penRef.current.style.opacity="0";});
 },[apiReady,layoutReady,activeStepId,visibleSteps,renderStep]);
 useEffect(()=>{
  if(!apiReady||!layoutReady||drawing||activeStepId||!visibleSteps.length)return;
  const pending=visibleSteps.map((step,index)=>({step,index})).filter(item=>!renderedRef.current.has(item.step.id));
  if(!pending.length)return;
  queueRef.current=queueRef.current.then(async()=>{
   for(const item of pending)await renderStep(item.step,item.index,false);
   const api=apiRef.current,elements=api?.getSceneElements()??[];
   if(api&&elements.length)api.scrollToContent(elements,{fitToContent:true,animate:true,duration:520});
  }).catch(()=>undefined);
 },[apiReady,layoutReady,drawing,activeStepId,visibleSteps,renderStep]);
 const isLive=!!drawing||!!activeStepId,actionCount=visibleSteps.reduce((sum,step)=>sum+pageElements(step).length,0);
 return (
  <section ref={boardRef} className={"tutor-edu-board tutor-edu-excalidraw-board"+(expanded?" is-expanded":"")} aria-label={title} data-animation-duration={drawing?Math.min(actionCount*220,9000):0}>
   <div className="tutor-edu-board-topbar tutor-edu-excalidraw-topbar">
    <div className="tutor-edu-board-heading"><span className={"tutor-edu-board-live-dot"+(isLive?" is-live":"")}/><span>{title}</span></div>
    <div className="tutor-edu-board-actions">
     <span className={"tutor-edu-board-status"+(isLive?" is-writing":"")}>{isLive?"Writing and explaining":renderedCount?"Lesson board ready":"Waiting for the lesson"}</span>
     <button type="button" onClick={onDownload} disabled={!onDownload||downloading||isLive||!renderedCount} aria-label="Download lesson canvas PDF" title="Download canvas PDF">{downloading?<span className="tutor-edu-board-spinner"/>:<FileDown size={14}/>}</button>
     <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?"Exit full screen":"Expand canvas"} title={expanded?"Exit full screen":"Expand canvas"}>{expanded?<Minimize2 size={14}/>:<Maximize2 size={14}/>}</button>
    </div>
   </div>
   <div ref={stageRef} className="tutor-edu-excalidraw-stage">
    <Excalidraw excalidrawAPI={attachApi} initialData={emptyInitialData} theme="dark" gridModeEnabled={false} viewModeEnabled={!!drawing} autoFocus={false} UIOptions={{canvasActions:{changeViewBackgroundColor:false,clearCanvas:false,export:false,loadScene:false,saveAsImage:false,saveToActiveFile:false,toggleTheme:false}}}/>
    <div ref={penRef} className="tutor-edu-excalidraw-pen" aria-hidden="true"><PenLine size={20}/></div>
    {!apiReady&&<div className="tutor-edu-excalidraw-loading">Starting the interactive teaching canvas…</div>}
   </div>
   <div className="tutor-edu-board-foot"><span>{visibleSteps.length?visibleSteps.length+" concept page(s)":"Ready for the lesson"}</span><span>Excalidraw · editable diagrams · animated pen</span></div>
  </section>
 );
}
