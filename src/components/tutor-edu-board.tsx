"use client";

import {useState} from "react";
import {Eraser,Maximize2,Minimize2,PenLine,RotateCcw} from "lucide-react";
import type {EduBoardAction} from "@/lib/types";

type Props={actions:EduBoardAction[];drawing?:boolean;onClear?:()=>void;title?:string};
const chalk:Record<string,string>={chalk:"#f4f0df",yellow:"#f1d36a",cyan:"#82d6e3",green:"#9ad7a2",red:"#ef9a91"};
function tone(value?:string){return chalk[value??"chalk"]??chalk.chalk;}
function safe(value:number){return Math.max(0,Math.min(1000,value));}
function boardY(value:number){return safe(value)*.65;}
function penRoute(action:EduBoardAction){
 if(action.type==="path")return {from:action.points[0]??{x:0,y:0},to:action.points.at(-1)??{x:0,y:0}};
 if(action.type==="line"||action.type==="arrow")return {from:{x:action.x,y:action.y},to:{x:action.x2,y:action.y2}};
 if(action.type==="rect")return {from:{x:action.x,y:action.y},to:{x:action.x+action.width,y:action.y+action.height}};
 if(action.type==="circle")return {from:{x:action.x-action.r,y:action.y},to:{x:action.x+action.r,y:action.y}};
 return {from:{x:action.x,y:action.y},to:{x:action.x,y:action.y}};
}

export default function TutorEduBoard({actions,drawing=false,onClear,title="Teacher's blackboard"}:Props){
 const [replay,setReplay]=useState(0);
 const [expanded,setExpanded]=useState(false);
 const board=(
  <section className="tutor-edu-board" aria-label={title} data-animation-duration={Math.min(Math.max(actions.length-1,0)*700,7000)+1400}>
   <div className="tutor-edu-board-topbar">
    <div className="tutor-edu-board-heading"><span className="tutor-edu-board-live-dot"/><span>{title}</span></div>
    <div className="tutor-edu-board-actions">
     <span className={"tutor-edu-board-status"+(drawing?" is-writing":"")}>{drawing?"AI is writing":"Interactive board"}</span>
     <button type="button" onClick={()=>setReplay(value=>value+1)} disabled={!actions.length} aria-label="Replay board drawing" title="Replay drawing"><RotateCcw size={14}/></button>
     {onClear&&<button type="button" onClick={onClear} disabled={!actions.length} aria-label="Clear board" title="Clear board"><Eraser size={14}/></button>}
     <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?"Exit fullscreen board":"Expand board"} title={expanded?"Exit fullscreen":"Expand board"}>{expanded?<Minimize2 size={14}/>:<Maximize2 size={14}/>}</button>
    </div>
   </div>
   <div className="tutor-edu-board-stage">
    <div className="tutor-edu-board-grain"/>
    <svg key={replay} className="tutor-edu-board-svg" viewBox="0 0 1000 650" role="img" aria-label="Animated lesson drawings">
     <defs>
      <pattern id="edu-board-grid" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M 44 0 L 0 0 0 44" fill="none" stroke="rgba(232,239,220,.045)" strokeWidth="1"/></pattern>
      <marker id="edu-board-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#f4f0df"/></marker>
     </defs>
     <rect width="1000" height="650" fill="url(#edu-board-grid)"/>
     {actions.map((action,index)=>{
      const delay=Math.min(index*700,7000);
      const style={animationDelay:delay+"ms"} as React.CSSProperties;
      const color=tone(action.color);
      const strokeWidth=("width" in action?action.width:undefined)??5;
      const fill="fill" in action&&action.fill?color+"22":"transparent";
      if(action.type==="text"||action.type==="formula")return <text key={replay+"-"+index} x={safe(action.x)} y={boardY(action.y)} className={"tutor-edu-board-ink"+(action.type==="formula"?" is-formula":"")} fill={color} fontSize={action.size??(action.type==="formula"?34:26)} style={style}>{action.text}</text>;
      if(action.type==="line"||action.type==="arrow")return <line key={replay+"-"+index} x1={safe(action.x)} y1={boardY(action.y)} x2={safe(action.x2)} y2={boardY(action.y2)} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" markerEnd={action.type==="arrow"?"url(#edu-board-arrow)":undefined} className="tutor-edu-board-stroke" pathLength={1} style={style}/>;
      if(action.type==="circle")return <circle key={replay+"-"+index} cx={safe(action.x)} cy={boardY(action.y)} r={action.r} stroke={color} strokeWidth={strokeWidth} fill={fill} className="tutor-edu-board-stroke" pathLength={1} style={style}/>;
      if(action.type==="rect")return <rect key={replay+"-"+index} x={safe(action.x)} y={boardY(action.y)} width={action.width} height={action.height} rx="9" stroke={color} strokeWidth={action.strokeWidth??5} fill={fill} className="tutor-edu-board-stroke" pathLength={1} style={style}/>;
      if(action.type==="path"){
       const d=action.points.map((point,i)=>(i?"L":"M")+" "+safe(point.x)+" "+boardY(point.y)).join(" ");
       return <path key={replay+"-"+index} d={d} fill="none" stroke={color} strokeWidth={action.width??6} strokeLinecap="round" strokeLinejoin="round" className="tutor-edu-board-stroke" pathLength={1} style={style}/>;
      }
      if(action.type==="dot")return <g key={replay+"-"+index} className="tutor-edu-board-ink" style={style}><circle cx={safe(action.x)} cy={boardY(action.y)} r="9" fill={color}/>{action.label&&<text x={safe(action.x)+15} y={boardY(action.y)-12} fill={color} fontSize="23">{action.label}</text>}</g>;
      return null;
     })}
    </svg>
    {drawing&&actions.map((action,index)=>{
      const route=penRoute(action),delay=Math.min(index*700,7000);
      return <span key={"pen-"+index} className="tutor-edu-ai-pen" style={{
        left:safe(route.from.x)/10+"%",top:boardY(route.from.y)/650*100+"%",
        "--pen-to-x":safe(route.to.x)/10+"%","--pen-to-y":boardY(route.to.y)/650*100+"%",
        animationDelay:delay+"ms"
      } as React.CSSProperties}><PenLine size={17}/></span>;
    })}
    {!actions.length&&<div className="tutor-edu-board-empty"><PenLine size={25}/><span>Your teacher&apos;s board</span><small>Equations, diagrams and ideas will appear here.</small></div>}
   </div>
   <div className="tutor-edu-board-foot"><span>{actions.length?actions.length+" pen strokes":"Ready for a lesson"}</span><span>AI teaching board</span></div>
  </section>
 );
 return expanded?<div className="tutor-edu-board-overlay" role="dialog" aria-modal="true" aria-label="Expanded teaching board" onClick={()=>setExpanded(false)}><div className="tutor-edu-board-expanded" onClick={event=>event.stopPropagation()}>{board}</div></div>:board;
}
