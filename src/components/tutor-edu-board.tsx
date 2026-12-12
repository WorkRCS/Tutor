"use client";

import {useEffect,useMemo,useRef,useState,type CSSProperties} from "react";
import {renderToString} from "katex";
import "katex/contrib/mhchem";
import {Eraser,FileDown,Maximize2,Minimize2,PenLine,RotateCcw} from "lucide-react";
import type {EduBoardAction,EduBoardStep} from "@/lib/types";

type Props={steps?:EduBoardStep[];actions:EduBoardAction[];drawing?:boolean;activeStepId?:string|null;completedStepIds?:string[];downloading?:boolean;onDownload?:()=>void;onClear?:()=>void;title?:string};
type Point={x:number;y:number};
type BoardLayout={width:number;height:number;xScale:number;yScale:number;sizeScale:number};
type PenRoute={from:Point;to:Point};
const chalk:Record<string,string>={chalk:"#edf3ff",yellow:"#f2d37d",cyan:"#8fd8f2",green:"#b7dfbd",red:"#f1a5a5"};
const DESKTOP_LAYOUT:BoardLayout={width:1000,height:562,xScale:1,yScale:.562,sizeScale:1};
const MOBILE_LAYOUT:BoardLayout={width:560,height:900,xScale:.56,yScale:.9,sizeScale:.76};
function tone(value?:string){return chalk[value??"chalk"]??chalk.chalk;}
function safe(value:number){return Math.max(0,Math.min(1000,Number.isFinite(value)?value:0));}
function mapX(value:number,layout:BoardLayout){return safe(value)*layout.xScale;}
function mapY(value:number,layout:BoardLayout){return safe(value)*layout.yScale;}
function formulaMarkup(value:string){
 const expression=value.trim().replace(/^\$\$?\s*/,"").replace(/\s*\$\$?$/,"");
 try{return renderToString(expression,{displayMode:true,throwOnError:false,strict:"ignore",trust:false,output:"htmlAndMathml"});}
 catch{return null;}
}
function penRoute(action:EduBoardAction,layout:BoardLayout):PenRoute{
 if(action.type==="text"||action.type==="formula"){
  const writingWidth=Math.min(440,Math.max(90,action.text.length*17));
  return {from:{x:mapX(action.x,layout),y:mapY(action.y,layout)},to:{x:mapX(action.x+writingWidth,layout),y:mapY(action.y,layout)}};
 }
 if(action.type==="path")return {
  from:action.points[0]?{x:mapX(action.points[0].x,layout),y:mapY(action.points[0].y,layout)}:{x:0,y:0},
  to:action.points.at(-1)?{x:mapX(action.points.at(-1)!.x,layout),y:mapY(action.points.at(-1)!.y,layout)}:{x:0,y:0}
 };
 if(action.type==="line"||action.type==="arrow")return {from:{x:mapX(action.x,layout),y:mapY(action.y,layout)},to:{x:mapX(action.x2,layout),y:mapY(action.y2,layout)}};
 if(action.type==="rect")return {from:{x:mapX(action.x,layout),y:mapY(action.y,layout)},to:{x:mapX(action.x+action.width,layout),y:mapY(action.y+action.height,layout)}};
 if(action.type==="circle")return {from:{x:mapX(action.x-action.r,layout),y:mapY(action.y,layout)},to:{x:mapX(action.x+action.r,layout),y:mapY(action.y,layout)}};
 if(action.type==="dot")return {from:{x:mapX(action.x,layout),y:mapY(action.y,layout)},to:{x:mapX(action.x,layout),y:mapY(action.y,layout)}};
 return {from:{x:0,y:0},to:{x:0,y:0}};
}
function smoothPath(points:Point[],layout:BoardLayout){
 const mapped=points.map(point=>({x:mapX(point.x,layout),y:mapY(point.y,layout)}));
 if(mapped.length<2)return "";
 if(mapped.length===2)return "M "+mapped[0].x+" "+mapped[0].y+" L "+mapped[1].x+" "+mapped[1].y;
 let d="M "+mapped[0].x+" "+mapped[0].y;
 for(let index=0;index<mapped.length-1;index++){
  const p0=mapped[Math.max(0,index-1)],p1=mapped[index],p2=mapped[index+1],p3=mapped[Math.min(mapped.length-1,index+2)];
  const c1={x:p1.x+(p2.x-p0.x)/6,y:p1.y+(p2.y-p0.y)/6};
  const c2={x:p2.x-(p3.x-p1.x)/6,y:p2.y-(p3.y-p1.y)/6};
  d+=" C "+c1.x+" "+c1.y+" "+c2.x+" "+c2.y+" "+p2.x+" "+p2.y;
 }
 return d;
}
function penAnimation(step:EduBoardStep,layout:BoardLayout,name:string){
 const routes=step.actions.map(action=>penRoute(action,layout));
 const count=routes.length;
 if(!count)return "";
 const position=(point:Point)=>"left:"+point.x/layout.width*100+"%;top:"+point.y/layout.height*100+"%;";
 const frames:string[]=[];
 routes.forEach((route,index)=>{
  const start=index/count*100,finish=(index+.78)/count*100,end=(index+1)/count*100,next=routes[index+1]?.from??route.to;
  frames.push(start.toFixed(3)+"%{"+position(route.from)+"}");
  frames.push(finish.toFixed(3)+"%{"+position(route.to)+"}");
  frames.push(end.toFixed(3)+"%{"+position(next)+"}");
 });
 return "@keyframes "+name+"{"+frames.join("")+"}";
}
function safeId(value:string){return value.replace(/[^a-zA-Z0-9_-]/g,"");}

export default function TutorEduBoard({steps=[],actions,drawing=false,activeStepId=null,completedStepIds=[],downloading=false,onDownload,onClear,title="Lesson canvas"}:Props){
 const [expanded,setExpanded]=useState(false);
 const [replayIndex,setReplayIndex]=useState(-1);
 const [compactLayout,setCompactLayout]=useState(false);
 const boardRef=useRef<HTMLElement|null>(null);
 const visibleSteps=useMemo(()=>steps.length?steps:(actions.length?[{id:"legacy",caption:"Saved lesson",narration:"",actions}]:[]),[steps,actions]);
 const entries=useMemo(()=>visibleSteps.flatMap((step,stepIndex)=>step.actions.map((action,actionIndex)=>({step,stepIndex,action,actionIndex,key:step.id+":"+actionIndex}))),[visibleSteps]);
 const formulas=useMemo(()=>{
  const result=new Map<string,string|null>();
  for(const entry of entries)if(entry.action.type==="formula")result.set(entry.key,formulaMarkup(entry.action.text));
  return result;
 },[entries]);
 const layout=compactLayout?MOBILE_LAYOUT:DESKTOP_LAYOUT;
 const replaying=replayIndex>=0;
 const displayStepId=activeStepId??(replaying?visibleSteps[replayIndex]?.id??null:null);
 const activeStep=visibleSteps.find(step=>step.id===displayStepId);
 const activeStepName=activeStep?"edu-pen-travel-"+safeId(activeStep.id):"";
 const activeStepPenCss=activeStep?penAnimation(activeStep,layout,activeStepName):"";
 const allActions=entries.length;
 const animationDuration=drawing?Math.min(allActions*480+1600,60000):0;
 const pageSteps=visibleSteps.length?visibleSteps:[{id:"empty-board",caption:"",narration:"",actions:[]}];

 useEffect(()=>{
  const element=boardRef.current;
  if(!element||typeof ResizeObserver==="undefined")return;
  const observer=new ResizeObserver(observations=>{
   const width=observations[0]?.contentRect.width??element.getBoundingClientRect().width;
   setCompactLayout(current=>current===(width<680)?current:width<680);
  });
  observer.observe(element);
  return()=>observer.disconnect();
 },[]);
 useEffect(()=>{
  if(!replaying)return;
  const step=visibleSteps[replayIndex];
  if(!step){setReplayIndex(-1);return;}
  const timer=window.setTimeout(()=>setReplayIndex(current=>current>=visibleSteps.length-1?-1:current+1),Math.max(950,step.actions.length*480+650));
  return()=>window.clearTimeout(timer);
 },[replayIndex,replaying,visibleSteps]);

 const board=(
  <section ref={boardRef} className="tutor-edu-board" aria-label={title} data-animation-duration={animationDuration}>
   <div className="tutor-edu-board-topbar">
    <div className="tutor-edu-board-heading"><span className={"tutor-edu-board-live-dot"+((drawing||replaying)?" is-live":"")}/><span>{title}</span></div>
    <div className="tutor-edu-board-actions">
     <span className={"tutor-edu-board-status"+((drawing||replaying)?" is-writing":"")}>{drawing?(activeStep?"Writing this step":"Preparing lesson"):replaying?"Replaying lesson":"Canvas ready"}</span>
     <button type="button" onClick={()=>setReplayIndex(0)} disabled={!entries.length||drawing||replaying} aria-label="Replay board drawing" title="Replay lesson"><RotateCcw size={14}/></button>
     {onClear&&<button type="button" onClick={onClear} disabled={!entries.length} aria-label="Clear canvas" title="Clear canvas"><Eraser size={14}/></button>}
     <button type="button" onClick={onDownload} disabled={!onDownload||downloading||drawing||replaying||!entries.length} aria-label="Download teaching canvas PDF" title="Download teaching canvas PDF">{downloading?<span className="tutor-edu-board-spinner"/>:<FileDown size={14}/>}</button>
     <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?"Exit fullscreen canvas":"Expand canvas"} title={expanded?"Exit fullscreen":"Expand canvas"}>{expanded?<Minimize2 size={14}/>:<Maximize2 size={14}/>}</button>
    </div>
   </div>
   <div className="tutor-edu-board-pages">
    {pageSteps.map((step,stepIndex)=>{
     const pageEntries=entries.filter(entry=>entry.step.id===step.id);
     const isActive=step.id===displayStepId;
     const isComplete=(!drawing&&!replaying)||completedStepIds.includes(step.id)||(replaying&&stepIndex<replayIndex);
     const stateClass=isActive?" is-active":isComplete?" is-complete":" is-waiting";
     const gridId="edu-board-grid-"+safeId(step.id),arrowId="edu-board-arrow-"+safeId(step.id);
     const hasActions=step.actions.length>0;
     return <article key={step.id} id={"edu-board-step-"+safeId(step.id)} className={"tutor-edu-board-page"+stateClass}>
      {step.caption&&<div className="tutor-edu-board-page-heading"><span>{String(stepIndex+1).padStart(2,"0")}</span><b>{step.caption}</b></div>}
      <div className="tutor-edu-board-stage" data-orientation={compactLayout?"portrait":"landscape"}>
       <div className="tutor-edu-board-grain"/>
       {isActive&&activeStepPenCss&&<style>{activeStepPenCss}</style>}
       <svg className="tutor-edu-board-svg" viewBox={"0 0 "+layout.width+" "+layout.height} preserveAspectRatio="xMidYMid meet" role="img" aria-label={"Lesson board page "+(stepIndex+1)}>
        <defs>
         <pattern id={gridId} width={40*layout.sizeScale} height={40*layout.sizeScale} patternUnits="userSpaceOnUse"><path d={"M "+40*layout.sizeScale+" 0 L 0 0 0 "+40*layout.sizeScale} fill="none" stroke="rgba(219,231,249,.065)" strokeWidth="1"/></pattern>
         <marker id={arrowId} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#edf3ff"/></marker>
        </defs>
        <rect x="0" y="0" width={layout.width} height={layout.height} fill={"url(#"+gridId+")"}/>
        {pageEntries.map(({action,actionIndex,key})=>{
         const color=tone(action.color),strokeWidth=(("width" in action?action.width:undefined)??5)*layout.sizeScale;
         const fill="fill" in action&&action.fill?color+"22":"transparent",style={animationDelay:actionIndex*480+"ms"} as CSSProperties;
         if(action.type==="text")return <text key={key} x={mapX(action.x,layout)} y={mapY(action.y,layout)} className={"tutor-edu-board-ink"+stateClass} fill={color} fontSize={(action.size??26)*layout.sizeScale} style={style}>{action.text}</text>;
         if(action.type==="formula")return null;
         if(action.type==="line"||action.type==="arrow")return <line key={key} x1={mapX(action.x,layout)} y1={mapY(action.y,layout)} x2={mapX(action.x2,layout)} y2={mapY(action.y2,layout)} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" markerEnd={action.type==="arrow"?"url(#"+arrowId+")":undefined} className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
         if(action.type==="circle")return <circle key={key} cx={mapX(action.x,layout)} cy={mapY(action.y,layout)} r={action.r*layout.sizeScale} stroke={color} strokeWidth={strokeWidth} fill={fill} className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
         if(action.type==="rect")return <rect key={key} x={mapX(action.x,layout)} y={mapY(action.y,layout)} width={action.width*layout.xScale} height={action.height*layout.yScale} rx={9*layout.sizeScale} stroke={color} strokeWidth={(action.strokeWidth??5)*layout.sizeScale} fill={fill} className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
         if(action.type==="path")return <path key={key} d={smoothPath(action.points,layout)} fill="none" stroke={color} strokeWidth={(action.width??6)*layout.sizeScale} strokeLinecap="round" strokeLinejoin="round" className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
         if(action.type==="dot")return <g key={key} className={"tutor-edu-board-ink"+stateClass} style={style}><circle cx={mapX(action.x,layout)} cy={mapY(action.y,layout)} r={9*layout.sizeScale} fill={color}/>{action.label&&<text x={mapX(action.x,layout)+15*layout.sizeScale} y={mapY(action.y,layout)-12*layout.sizeScale} fill={color} fontSize={23*layout.sizeScale}>{action.label}</text>}</g>;
         return null;
        })}
       </svg>
       <div className="tutor-edu-board-formulas" aria-label="Typeset mathematical expressions">
        {pageEntries.map(({action,actionIndex,key})=>{
         if(action.type!=="formula"||(!isActive&&!isComplete))return null;
         const markup=formulas.get(key);
         const style={left:safe(action.x)/10+"%",top:safe(action.y)/10+"%",fontSize:((action.size??34)*layout.sizeScale/32)+"em",color:tone(action.color),animationDelay:actionIndex*480+"ms"} as CSSProperties;
         return <div key={key} className={"tutor-edu-board-formula"+stateClass} style={style}>{markup?<span dangerouslySetInnerHTML={{__html:markup}}/>:<span>{action.text}</span>}</div>;
        })}
       </div>
       {(drawing||replaying)&&isActive&&activeStep?.actions.length? <span className="tutor-edu-ai-pen" style={{animationName:activeStepName,animationDuration:Math.max(1.2,activeStep.actions.length*.48)+"s"} as CSSProperties}><PenLine size={19}/></span>:null}
       {!hasActions&&<div className="tutor-edu-board-empty"><PenLine size={25}/><span>Your lesson canvas is ready</span><small>A clear board page will appear as the explanation is built.</small></div>}
      </div>
     </article>;
    })}
   </div>
   <div className="tutor-edu-board-foot"><span>{allActions?allActions+" canvas marks":"Ready for a lesson"}</span><span>LaTeX · graphs · labelled diagrams</span></div>
  </section>
 );
 return expanded?<div className="tutor-edu-board-overlay" role="dialog" aria-modal="true" aria-label="Expanded lesson canvas" onClick={()=>setExpanded(false)}><div className="tutor-edu-board-expanded" onClick={event=>event.stopPropagation()}>{board}</div></div>:board;
}
