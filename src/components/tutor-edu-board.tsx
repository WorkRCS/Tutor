"use client";

import {useMemo,useState,type CSSProperties} from "react";
import {renderToString} from "katex";
import "katex/contrib/mhchem";
import {Eraser,FileDown,Maximize2,Minimize2,PenLine,RotateCcw} from "lucide-react";
import type {EduBoardAction,EduBoardStep} from "@/lib/types";

type Props={steps?:EduBoardStep[];actions:EduBoardAction[];drawing?:boolean;activeStepId?:string|null;completedStepIds?:string[];downloading?:boolean;onDownload?:()=>void;onClear?:()=>void;title?:string};
const chalk:Record<string,string>={chalk:"#edf3ff",yellow:"#f2d37d",cyan:"#8fd8f2",green:"#b7dfbd",red:"#f1a5a5"};
function tone(value?:string){return chalk[value??"chalk"]??chalk.chalk;}
function safe(value:number){return Math.max(0,Math.min(1000,value));}
function boardY(value:number){return safe(value)*.65;}
function penRoute(action:EduBoardAction){
 if(action.type==="text"||action.type==="formula"){
  const writingWidth=Math.min(440,Math.max(100,action.text.length*19));
  return {from:{x:action.x,y:action.y},to:{x:safe(action.x+writingWidth),y:action.y}};
 }
 if(action.type==="path")return {from:action.points[0]??{x:0,y:0},to:action.points.at(-1)??{x:0,y:0}};
 if(action.type==="line"||action.type==="arrow")return {from:{x:action.x,y:action.y},to:{x:action.x2,y:action.y2}};
 if(action.type==="rect")return {from:{x:action.x,y:action.y},to:{x:action.x+action.width,y:action.y+action.height}};
 if(action.type==="circle")return {from:{x:action.x-action.r,y:action.y},to:{x:action.x+action.r,y:action.y}};
 return {from:{x:action.x,y:action.y},to:{x:action.x,y:action.y}};
}
function formulaMarkup(value:string){
 const expression=value.trim().replace(/^\$\$?\s*/,"").replace(/\s*\$\$?$/,"");
 try{return renderToString(expression,{displayMode:true,throwOnError:false,strict:"ignore",trust:false,output:"htmlAndMathml"});}
 catch{return null;}
}
export default function TutorEduBoard({steps=[],actions,drawing=false,activeStepId=null,completedStepIds=[],downloading=false,onDownload,onClear,title="Lesson canvas"}:Props){
 const [replay,setReplay]=useState(0),[expanded,setExpanded]=useState(false),[showAllNotes,setShowAllNotes]=useState(false);
 const visibleSteps=steps.length?steps:(actions.length?[{id:"legacy",caption:"Saved lesson",narration:"",actions}]:[]);
 const entries=useMemo(()=>visibleSteps.flatMap((step,stepIndex)=>step.actions.map((action,actionIndex)=>({step,stepIndex,action,actionIndex,key:step.id+":"+actionIndex}))),[visibleSteps]);
 const formulas=useMemo(()=>{const result=new Map<string,string|null>();for(const entry of entries){if(entry.action.type==="formula")result.set(entry.key,formulaMarkup(entry.action.text));}return result;},[entries]);
 const activeStep=visibleSteps.find(step=>step.id===activeStepId);
 const allNotes=showAllNotes?visibleSteps:visibleSteps.slice(-2);
 const animationDuration=drawing?Math.min(entries.length*420+1400,32000):0;
 const board=(
  <section className="tutor-edu-board" aria-label={title} data-animation-duration={animationDuration}>
   <div className="tutor-edu-board-topbar">
    <div className="tutor-edu-board-heading"><span className={"tutor-edu-board-live-dot"+(drawing?" is-live":"")}/><span>{title}</span></div>
    <div className="tutor-edu-board-actions">
     <span className={"tutor-edu-board-status"+(drawing?" is-writing":"")}>{drawing?(activeStep?"Teacher is explaining":"Preparing the next step"):"Lesson canvas ready"}</span>
     <button type="button" onClick={()=>setReplay(value=>value+1)} disabled={!entries.length} aria-label="Replay board drawing" title="Replay drawing"><RotateCcw size={14}/></button>
     {onClear&&<button type="button" onClick={onClear} disabled={!entries.length} aria-label="Clear canvas" title="Clear canvas"><Eraser size={14}/></button>}
     <button type="button" onClick={onDownload} disabled={!onDownload||downloading||drawing||!entries.length} aria-label="Download teaching canvas PDF" title="Download teaching canvas PDF">{downloading?<span className="tutor-edu-board-spinner"/>:<FileDown size={14}/>}</button>
     <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?"Exit fullscreen canvas":"Expand canvas"} title={expanded?"Exit fullscreen":"Expand canvas"}>{expanded?<Minimize2 size={14}/>:<Maximize2 size={14}/>}</button>
    </div>
   </div>
   <div className="tutor-edu-board-stage">
    <div className="tutor-edu-board-grain"/>
    <svg key={replay} className="tutor-edu-board-svg" viewBox="0 0 1000 650" role="img" aria-label="Step-by-step animated lesson canvas">
     <defs>
      <pattern id="edu-board-grid" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M 44 0 L 0 0 0 44" fill="none" stroke="rgba(219,231,249,.065)" strokeWidth="1"/></pattern>
      <marker id="edu-board-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#edf3ff"/></marker>
     </defs>
     <rect width="1000" height="650" fill="url(#edu-board-grid)"/>
     {entries.map(({step,action,actionIndex,key})=>{
      const isActive=step.id===activeStepId;
      const isComplete=!drawing||completedStepIds.includes(step.id)||(!steps.length);
      const stateClass=isActive?" is-active":isComplete?" is-complete":" is-waiting";
      const style={animationDelay:actionIndex*360+"ms"} as CSSProperties;
      const color=tone(action.color),strokeWidth=("width" in action?action.width:undefined)??5;
      const fill="fill" in action&&action.fill?color+"22":"transparent";
      if(action.type==="text")return <text key={key} x={safe(action.x)} y={boardY(action.y)} className={"tutor-edu-board-ink"+stateClass} fill={color} fontSize={action.size??26} style={style}>{action.text}</text>;
      if(action.type==="formula")return null;
      if(action.type==="line"||action.type==="arrow")return <line key={key} x1={safe(action.x)} y1={boardY(action.y)} x2={safe(action.x2)} y2={boardY(action.y2)} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" markerEnd={action.type==="arrow"?"url(#edu-board-arrow)":undefined} className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
      if(action.type==="circle")return <circle key={key} cx={safe(action.x)} cy={boardY(action.y)} r={action.r} stroke={color} strokeWidth={strokeWidth} fill={fill} className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
      if(action.type==="rect")return <rect key={key} x={safe(action.x)} y={boardY(action.y)} width={action.width} height={action.height} rx="9" stroke={color} strokeWidth={action.strokeWidth??5} fill={fill} className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
      if(action.type==="path"){
       const d=action.points.map((point,i)=>(i?"L":"M")+" "+safe(point.x)+" "+boardY(point.y)).join(" ");
       return <path key={key} d={d} fill="none" stroke={color} strokeWidth={action.width??6} strokeLinecap="round" strokeLinejoin="round" className={"tutor-edu-board-stroke"+stateClass} pathLength={1} style={style}/>;
      }
      if(action.type==="dot")return <g key={key} className={"tutor-edu-board-ink"+stateClass} style={style}><circle cx={safe(action.x)} cy={boardY(action.y)} r="9" fill={color}/>{action.label&&<text x={safe(action.x)+15} y={boardY(action.y)-12} fill={color} fontSize="23">{action.label}</text>}</g>;
      return null;
     })}
    </svg>
    <div className="tutor-edu-board-formulas" aria-label="Typeset mathematical expressions">
     {entries.map(({step,action,actionIndex,key})=>{
      if(action.type!=="formula")return null;
      const isActive=step.id===activeStepId,isComplete=!drawing||completedStepIds.includes(step.id);
      const markup=formulas.get(key);
      if(!isActive&&!isComplete)return null;
      const style={left:safe(action.x)/10+"%",top:boardY(action.y)/650*100+"%",fontSize:((action.size??34)/32)+"em",animationDelay:actionIndex*360+"ms"} as CSSProperties;
      return <div key={key} className={"tutor-edu-board-formula"+(isActive?" is-active":" is-complete")} style={style}>{markup?<span dangerouslySetInnerHTML={{__html:markup}}/>:<span>{action.text}</span>}</div>;
     })}
    </div>
    {drawing&&entries.filter(entry=>entry.step.id===activeStepId).map(({action,actionIndex,key})=>{
      const route=penRoute(action);
      return <span key={"pen-"+key} className="tutor-edu-ai-pen" style={{left:safe(route.from.x)/10+"%",top:boardY(route.from.y)/650*100+"%","--pen-to-x":safe(route.to.x)/10+"%","--pen-to-y":boardY(route.to.y)/650*100+"%",animationDelay:actionIndex*360+"ms"} as CSSProperties}><PenLine size={17}/></span>;
    })}
    {!entries.length&&<div className="tutor-edu-board-empty"><PenLine size={25}/><span>Your lesson canvas is ready</span><small>The teacher will write equations and draw as the explanation unfolds.</small></div>}
   </div>
   {visibleSteps.length>0&&<div className="tutor-edu-board-notes">
    <div className="tutor-edu-board-notes-head"><span>{activeStep?"Now explaining":drawing?"Lesson steps":"What the teacher covered"}</span>{visibleSteps.length>2&&<button type="button" onClick={()=>setShowAllNotes(value=>!value)}>{showAllNotes?"Show less":"Show all steps"}</button>}</div>
    <div className="tutor-edu-board-notes-list">{allNotes.map(step=><div key={step.id} className={"tutor-edu-board-note"+(step.id===activeStepId?" is-current":"")}>{step.caption&&<b>{step.caption}</b>}{step.narration&&<p>{step.narration}</p>}</div>)}</div>
   </div>}
   <div className="tutor-edu-board-foot"><span>{entries.length?entries.length+" canvas marks":"Ready for a lesson"}</span><span>LaTeX · diagrams · spoken steps</span></div>
  </section>
 );
 return expanded?<div className="tutor-edu-board-overlay" role="dialog" aria-modal="true" aria-label="Expanded lesson canvas" onClick={()=>setExpanded(false)}><div className="tutor-edu-board-expanded" onClick={event=>event.stopPropagation()}>{board}</div></div>:board;
}
