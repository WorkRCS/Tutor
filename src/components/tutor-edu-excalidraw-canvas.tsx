"use client";

import {useId,useMemo,type CSSProperties} from "react";
import {FileDown,LoaderCircle} from "lucide-react";
import {renderToString} from "katex";
import type {EduBoardAction,EduBoardElement,EduBoardStep} from "@/lib/types";

export type TutorEduNotebookBoardProps={
 steps?:EduBoardStep[];
 actions:EduBoardAction[];
 drawing?:boolean;
 activeStepId?:string|null;
 completedStepIds?:string[];
 downloading?:boolean;
 onDownload?:()=>void;
 title?:string;
};

type Point={x:number;y:number};
type Box={x:number;y:number;width:number;height:number};
type TextItem=Extract<EduBoardElement,{type:"text"|"formula"}>;
type ShapeItem=Extract<EduBoardElement,{type:"rectangle"|"ellipse"|"diamond"}>;
type TableItem=Extract<EduBoardElement,{type:"table"}>;
type ChartItem=Extract<EduBoardElement,{type:"chart"}>;
type PlacedText={item:TextItem;x:number;y:number;width:number;height:number;lines:string[];fontSize:number;color:string;index:number};
type PageLayout={texts:PlacedText[];height:number;visuals:Array<{item:ShapeItem|TableItem|ChartItem;x:number;y:number;width:number;height:number;index:number}>};

const PAGE_WIDTH=1000;
const BASE_PAGE_HEIGHT=1180;
const INK:Record<string,string>={
 chalk:"#273b58",blue:"#386da8",cyan:"#2786a6",green:"#38865c",
 yellow:"#ae7b28",red:"#c3545e",violet:"#7656a2"
};
const FILL:Record<string,string>={
 chalk:"#e9eef5",blue:"#e9f0fb",cyan:"#e4f3f6",green:"#e8f4e9",
 yellow:"#fbf3df",red:"#fae9e9",violet:"#f1ebf8"
};

function safeText(value:unknown,max=500){
 return (typeof value==="string"||typeof value==="number"?String(value):"").slice(0,max);
}
function clamp(value:number,min=0,max=1000){return Math.max(min,Math.min(max,Number.isFinite(value)?value:min));}
function mapX(value:number){return 48+clamp(value)*.9;}
function mapY(value:number){return 150+clamp(value)*.88;}
function wrapText(value:string,maxChars:number){
 const lines:string[]=[];
 for(const paragraph of value.split(/\r?\n/)){
  const words=paragraph.split(/\s+/).filter(Boolean);let line="";
  for(const word of words){
   if(line&&line.length+word.length+1>maxChars){lines.push(line);line="";}
   if(word.length>maxChars){
    if(line){lines.push(line);line="";}
    for(let index=0;index<word.length;index+=maxChars)lines.push(word.slice(index,index+maxChars));
   }else line=[line,word].filter(Boolean).join(" ");
  }
  if(line)lines.push(line);
  if(!words.length)lines.push("");
 }
 return lines.length?lines:[""];
}
function intersects(a:Box,b:Box,gap=10){
 return a.x<b.x+b.width+gap&&a.x+a.width+gap>b.x&&a.y<b.y+b.height+gap&&a.y+a.height+gap>b.y;
}
function legacyFormula(value:string){
 return value.replace(/\$\$?/g,"").replace(/\\(?:left|right|displaystyle|text)\b/g,"").replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,"\\frac{$1}{$2}").replace(/\\times/g,"\\times").trim();
}
function legacyElements(actions:EduBoardAction[]):EduBoardElement[]{
 return actions.map(action=>{
  if(action.type==="text")return {type:"text",x:action.x,y:action.y,text:action.text,fontSize:action.size??22,color:action.color??"chalk"};
  if(action.type==="formula")return {type:"formula",x:action.x,y:action.y,latex:legacyFormula(action.text),fontSize:action.size??26,color:action.color??"blue"};
  if(action.type==="rect")return {type:"rectangle",x:action.x,y:action.y,width:action.width,height:action.height,color:action.color??"chalk",fill:!!action.fill,strokeWidth:action.strokeWidth??2};
  if(action.type==="circle")return {type:"ellipse",x:action.x-action.r,y:action.y-action.r,width:action.r*2,height:action.r*2,color:action.color??"chalk",fill:!!action.fill,strokeWidth:action.width??2};
  if(action.type==="line")return {type:"line",points:[{x:action.x,y:action.y},{x:action.x2,y:action.y2}],color:action.color??"chalk",strokeWidth:action.width??2};
  if(action.type==="arrow")return {type:"arrow",points:[{x:action.x,y:action.y},{x:action.x2,y:action.y2}],color:action.color??"chalk",strokeWidth:action.width??2};
  if(action.type==="path")return {type:"line",points:action.points.map(point=>({x:point.x,y:point.y})),color:action.color??"chalk",strokeWidth:action.width??3};
  if(action.type==="dot")return {type:"ellipse",x:action.x-8,y:action.y-8,width:16,height:16,label:action.label,color:action.color??"cyan",fill:true};
  return {type:"ellipse",x:0,y:0,width:16,height:16,color:"cyan",fill:true};
 });
}
function elementsFor(step:EduBoardStep):EduBoardElement[]{return step.elements?.length?step.elements:legacyElements(step.actions??[]);}
function visualBounds(item:ShapeItem|TableItem|ChartItem):Box{
 const width=Math.min(PAGE_WIDTH-100,Math.max(60,Number(item.width)||220)*.9);
 const x=Math.min(mapX(item.x),PAGE_WIDTH-width-44);
 const height=Math.min(760,Math.max(40,Number(item.height)||160)*.88);
 const y=mapY(item.y);
 return {x,y,width,height};
}
function layoutPage(step:EduBoardStep):PageLayout{
 const elements=elementsFor(step);
 const visuals=elements.map((item,index)=>({item,index}))
  .filter((entry):entry is {item:ShapeItem|TableItem|ChartItem;index:number}=>
    entry.item.type==="rectangle"||entry.item.type==="ellipse"||entry.item.type==="diamond"||entry.item.type==="table"||entry.item.type==="chart")
  .map(({item,index})=>({item,index,...visualBounds(item)}));
 const occupied:Box[]=visuals.map(({x,y,width,height})=>({x,y,width,height}));
 const textEntries=elements.map((item,index)=>({item,index}))
  .filter((entry):entry is {item:TextItem;index:number}=>entry.item.type==="text"||entry.item.type==="formula")
  .sort((a,b)=>a.item.y-b.item.y||a.item.x-b.item.x);
 const texts:PlacedText[]=[];
 let bottom=BASE_PAGE_HEIGHT;
 for(const {item,index} of textEntries){
  const x=Math.min(mapX(item.x),850),fontSize=Math.max(15,Math.min(34,item.fontSize??(item.type==="formula"?27:22)));
  const width=Math.max(145,Math.min(930-x,930));
  const maxChars=Math.max(12,Math.floor(width/(fontSize*.54)));
  const value=item.type==="formula"?item.latex:item.text;
  const lines=item.type==="formula"?[value]:wrapText(value,maxChars);
  const lineHeight=fontSize*1.52;
  const height=Math.max(lineHeight*1.25,lines.length*lineHeight+6);
  let y=mapY(item.y);
  let candidate:Box={x,y,width,height};
  for(let attempt=0;attempt<occupied.length+1;attempt++){
   const collision=occupied.find(box=>intersects(candidate,box,12));
   if(!collision)break;
   y=collision.y+collision.height+18;
   candidate={...candidate,y};
  }
  const placed:PlacedText={item,x,y,width,height,lines,fontSize,color:INK[item.color??"chalk"]??INK.chalk,index};
  texts.push(placed);occupied.push(candidate);bottom=Math.max(bottom,y+height+36);
 }
 for(const visual of visuals)bottom=Math.max(bottom,visual.y+visual.height+55);
 return {texts,visuals,height:Math.min(2200,Math.max(BASE_PAGE_HEIGHT,bottom))};
}

function renderMath(latex:string,displayMode=false){
 try{
  const clean=latex.replace(/^\$\$?/, "").replace(/\$\$?$/, "");
  return renderToString(clean,{throwOnError:false,strict:"ignore",trust:false,displayMode,output:"html"});
 }catch{return null;}
}
function NotebookInline({value}:{value:string}){
 const tokens=value.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|==[^=\n]+==|!![^!\n]+!!|\+\+[^+\n]+\+\+|\^\^[^^\n]+\^\^|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\x60[^\x60\n]+\x60)/g).filter(Boolean);
 return <>{tokens.map((token,index)=>{
  if(token.startsWith("$$")||token.startsWith("$")){
   const html=renderMath(token,token.startsWith("$$"));
   return html?<span key={index} className="tutor-edu-notebook-math" dangerouslySetInnerHTML={{__html:html}}/>:<span key={index}>{token}</span>;
  }
  if(token.startsWith("=="))return <mark key={index} className="tutor-edu-notebook-mark is-yellow">{token.slice(2,-2)}</mark>;
  if(token.startsWith("!!"))return <mark key={index} className="tutor-edu-notebook-mark is-red">{token.slice(2,-2)}</mark>;
  if(token.startsWith("++"))return <mark key={index} className="tutor-edu-notebook-mark is-green">{token.slice(2,-2)}</mark>;
  if(token.startsWith("^^"))return <u key={index} className="tutor-edu-notebook-underline">{token.slice(2,-2)}</u>;
  if(token.startsWith("**"))return <strong key={index}>{token.slice(2,-2)}</strong>;
  if(token.startsWith("*"))return <em key={index}>{token.slice(1,-1)}</em>;
  if(token.startsWith("`"))return <code key={index}>{token.slice(1,-1)}</code>;
  return <span key={index}>{token}</span>;
 })}</>;
}
function NotebookText({entry,animate,order}:{entry:PlacedTextWithPage;animate:boolean;order:number}){
 const style:CSSProperties={
  left:(entry.x/PAGE_WIDTH*100)+"%",
  top:(entry.y/entry.pageHeight*100)+"%",
  width:(entry.width/PAGE_WIDTH*100)+"%",
  color:entry.color,
  fontSize:"clamp(8px,"+(entry.fontSize/PAGE_WIDTH*100)+"cqw,24px)",
  lineHeight:1.48,
  animationDelay:animate?(order*.12)+"s":"0s"
 };
 if(entry.item.type==="formula"){
  const html=renderMath(entry.item.latex,true);
  return <div className={"tutor-edu-notebook-formula"+(animate?" is-writing":"")} style={style} aria-label={"Formula "+entry.item.latex}>
   {html?<span dangerouslySetInnerHTML={{__html:html}}/>:<span>{entry.item.latex}</span>}
  </div>;
 }
 return <div className={"tutor-edu-notebook-text"+(animate?" is-writing":"")} style={style}>
  {entry.lines.map((line,index)=><span className="tutor-edu-notebook-line" key={index} style={{animationDelay:animate?(order*.12+index*.16)+"s":"0s"}}><NotebookInline value={line}/></span>)}
 </div>;
}
type PlacedTextWithPage=PlacedText&{pageHeight:number};

function pointString(points:Point[]){return points.map(point=>mapX(point.x)+","+mapY(point.y)).join(" ");}
function piePath(cx:number,cy:number,r:number,start:number,end:number){
 const a=(start-90)*Math.PI/180,b=(end-90)*Math.PI/180;
 const x1=cx+r*Math.cos(a),y1=cy+r*Math.sin(a),x2=cx+r*Math.cos(b),y2=cy+r*Math.sin(b);
 return "M "+cx+" "+cy+" L "+x1+" "+y1+" A "+r+" "+r+" 0 "+(end-start>180?1:0)+" 1 "+x2+" "+y2+" Z";
}
function NotebookChart({item,x,y,width,height,animate,order}:{item:ChartItem;x:number;y:number;width:number;height:number;animate:boolean;order:number}){
 const labels=item.labels.slice(0,10),series=item.series.slice(0,4);
 const values=series.flatMap(entry=>entry.values.slice(0,labels.length));
 const max=Math.max(1,...values),min=Math.min(0,...values),colors=["#3978ae","#39946b","#c58b35","#875fa8"];
 const chartWidth=600,chartHeight=300;
 return <div className={"tutor-edu-notebook-chart"+(animate?" is-writing":"")} style={{left:x/PAGE_WIDTH*100+"%",top:y/height*100+"%",width:width/PAGE_WIDTH*100+"%",height:Math.max(120, (item.height||190)*.88)/height*100+"%",animationDelay:(order*.12)+"s"}}>
  {item.title&&<b>{item.title}</b>}
  <svg viewBox={"0 0 "+chartWidth+" "+chartHeight} role="img" aria-label={item.title||item.chartType+" chart"}>
   <defs><marker id={"notebook-chart-arrow-"+order} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#6a7d94"/></marker></defs>
   {item.chartType==="pie"?(()=>{
    const data=series[0]?.values.slice(0,labels.length)??[],total=data.reduce((sum,value)=>sum+Math.max(0,value),0)||1;
    let start=0;
    return <g>{data.map((value,index)=>{const angle=Math.max(0,value)/total*360,path=piePath(150,145,112,start,start+angle);start+=angle;return <path key={index} d={path} pathLength={1} fill={colors[index%colors.length]} stroke="#fff" strokeWidth="3" className={animate?"tutor-edu-notebook-draw":""}/>})}</g>;
   })():<>
    {[0,1,2,3,4].map(tick=><line key={tick} x1="58" x2="580" y1={248-tick*52} y2={248-tick*52} stroke="#e5ebf2" strokeWidth="1"/>)}
    <path d="M58 18 V248 H584" fill="none" stroke="#8798ab" strokeWidth="2"/>
    {item.chartType==="bar"?series.map((entry,seriesIndex)=><g key={entry.name}>{entry.values.slice(0,labels.length).map((value,index)=>{
     const groupWidth=500/Math.max(1,labels.length),barWidth=Math.min(30,groupWidth/(series.length+1));
     const x0=68+index*groupWidth+(groupWidth-series.length*barWidth)/2+seriesIndex*barWidth;
     const barHeight=Math.max(1,(value-min)/(max-min||1)*205);
     return <rect key={index} x={x0} y={248-barHeight} width={barWidth*.84} height={barHeight} rx="4" pathLength={1} fill={colors[seriesIndex%colors.length]} className={animate?"tutor-edu-notebook-draw":""}/>;
    })}</g>):series.map((entry,index)=><g key={entry.name}>
     <polyline points={entry.values.slice(0,labels.length).map((value,i)=>(68+i*(500/Math.max(1,labels.length-1)))+","+ (248-(value-min)/(max-min||1)*205)).join(" ")} fill="none" stroke={colors[index%colors.length]} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className={animate?"tutor-edu-notebook-draw":""}/>
     {entry.values.slice(0,labels.length).map((value,i)=><circle key={i} cx={68+i*(500/Math.max(1,labels.length-1))} cy={248-(value-min)/(max-min||1)*205} r="5" fill={colors[index%colors.length]}/>)}
    </g>)}
    {labels.map((label,index)=><text key={label+index} x={68+index*(500/Math.max(1,labels.length-1))} y="270" textAnchor="middle" fontSize="12" fill="#53667d">{label.slice(0,12)}</text>)}
    {item.xAxisLabel&&<text x="320" y="292" textAnchor="middle" fontSize="13" fill="#455d78">{item.xAxisLabel}</text>}
    {item.yAxisLabel&&<text transform="translate(18 145) rotate(-90)" textAnchor="middle" fontSize="13" fill="#455d78">{item.yAxisLabel}</text>}
   </>}
  </svg>
  <div className="tutor-edu-notebook-chart-legend">{series.map((entry,index)=><span key={entry.name}><i style={{background:colors[index%colors.length]}}/>{entry.name}</span>)}</div>
 </div>;
}

function BoardElementLayer({step,layout,animate}:{step:EduBoardStep;layout:PageLayout;animate:boolean}){
 const markerId="edu-arrow-"+useId().replace(/[^a-zA-Z0-9_-]/g,"");
 const elements=elementsFor(step);
 const strokes=elements.map((item,index)=>{
  if(item.type==="line"||item.type==="arrow"){
   const color=INK[item.color??"chalk"]??INK.chalk;
   const middle=item.points[Math.floor((item.points.length-1)/2)]??item.points[0];
   return <g key={index}>
    <polyline points={pointString(item.points)} pathLength={1} fill="none" stroke={color} strokeWidth={item.strokeWidth??3} strokeLinecap="round" strokeLinejoin="round" markerEnd={item.type==="arrow"?"url(#"+markerId+")":undefined} className={animate?"tutor-edu-notebook-draw":""} style={{animationDelay:(index*.14)+"s"}}/>
    {item.label&&<text x={mapX(middle.x)} y={mapY(middle.y)-12} textAnchor="middle" fontSize="18" fontStyle="italic" fontFamily="Segoe Print, Comic Sans MS, cursive" fill={color}>{item.label}</text>}
   </g>;
  }
  if(item.type==="rectangle"||item.type==="ellipse"||item.type==="diamond"){
   const w=Math.min(850,Math.max(10,item.width*.9)),h=Math.min(700,Math.max(10,item.height*.88)),x=Math.min(mapX(item.x),PAGE_WIDTH-w-42),y=mapY(item.y);
   const stroke=INK[item.color??"chalk"]??INK.chalk,fill=item.fill?(FILL[item.fillColor??item.color??"blue"]??FILL.blue):"rgba(255,255,255,0)";
   const className=animate?"tutor-edu-notebook-draw":"";
   const shape=item.type==="rectangle"
    ?<rect x={x} y={y} width={w} height={h} rx="8" pathLength={1} stroke={stroke} fill={fill} strokeWidth={item.strokeWidth??3} className={className} style={{animationDelay:(index*.14)+"s"}}/>
    :item.type==="ellipse"
     ?<ellipse cx={x+w/2} cy={y+h/2} rx={w/2} ry={h/2} pathLength={1} stroke={stroke} fill={fill} strokeWidth={item.strokeWidth??3} className={className} style={{animationDelay:(index*.14)+"s"}}/>
     :<polygon points={(x+w/2)+","+y+" "+(x+w)+","+(y+h/2)+" "+(x+w/2)+","+(y+h)+" "+x+","+(y+h/2)} pathLength={1} stroke={stroke} fill={fill} strokeWidth={item.strokeWidth??3} className={className} style={{animationDelay:(index*.14)+"s"}}/>;
   return <g key={index}>{shape}{item.label&&<text x={x+w/2} y={y+h/2} dominantBaseline="middle" textAnchor="middle" fontSize="21" fontWeight="600" fill={stroke}>{item.label}</text>}</g>;
  }
  return null;
 });
 const tables=layout.visuals.filter(({item})=>item.type==="table").map(({item,x,y,width,height,index})=>{
  const table=item as TableItem;
  return <div key={index} className={"tutor-edu-notebook-table"+(animate?" is-writing":"")} style={{left:x/PAGE_WIDTH*100+"%",top:y/layout.height*100+"%",width:width/PAGE_WIDTH*100+"%",height:height/layout.height*100+"%",animationDelay:(index*.14)+"s"}}>
   <table><thead><tr>{table.columns.map((column,columnIndex)=><th key={columnIndex}>{column}</th>)}</tr></thead><tbody>{table.rows.map((row,rowIndex)=><tr key={rowIndex}>{table.columns.map((_,columnIndex)=><td key={columnIndex}>{row[columnIndex]??"—"}</td>)}</tr>)}</tbody></table>
  </div>;
 });
 const charts=layout.visuals.filter(({item})=>item.type==="chart").map(({item,x,y,width,index})=><NotebookChart key={index} item={item as ChartItem} x={x} y={y} width={width} height={layout.height} animate={animate} order={index}/>);
 return <div className="tutor-edu-notebook-ink">
  <svg className="tutor-edu-notebook-svg" viewBox={"0 0 "+PAGE_WIDTH+" "+layout.height} preserveAspectRatio="none" aria-hidden="true">
   <defs><marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#536d8b"/></marker></defs>
   {strokes}
  </svg>
  {layout.texts.map((entry,index)=><NotebookText key={entry.index} entry={{...entry,pageHeight:layout.height}} animate={animate} order={index}/>)}
  {tables}{charts}
 </div>;
}

export default function TutorEduNotebookBoard({
 steps=[],actions,drawing=false,activeStepId=null,completedStepIds=[],downloading=false,
 onDownload,title="Lesson notebook"
}:TutorEduNotebookBoardProps){
 const visibleSteps=useMemo(()=>steps.length?steps:(actions.length?[{id:"legacy",caption:"Saved lesson",narration:"",actions}]:[]),[steps,actions]);
 const isLive=!!drawing||!!activeStepId;
 const activeIndex=visibleSteps.findIndex(step=>step.id===activeStepId);
 const status=activeIndex>=0?"Writing page "+(activeIndex+1)+" of "+visibleSteps.length:isLive?"Preparing lesson":completedStepIds.length?"Lesson ready":visibleSteps.length?"Lesson notes":"Waiting for your question";
 const totalDuration=visibleSteps.reduce((total,step)=>total+elementsFor(step).length*140,0);
 return <section className="tutor-edu-board tutor-edu-notebook" aria-label={title} data-animation-duration={isLive?Math.min(totalDuration,9000):0}>
  <header className="tutor-edu-notebook-header">
   <div className="tutor-edu-notebook-heading">
    <span className={"tutor-edu-board-live-dot"+(isLive?" is-live":"")}/>
    <div><strong>{title}</strong><small>{status}</small></div>
   </div>
   <div className="tutor-edu-notebook-tools">
    {isLive&&<span className="tutor-edu-notebook-writing"><LoaderCircle size={12} className="animate-spin"/> Teaching</span>}
    <span className="tutor-edu-notebook-page-count">{visibleSteps.length} {visibleSteps.length===1?"page":"pages"}</span>
    {onDownload&&<button type="button" onClick={onDownload} disabled={downloading||isLive||!visibleSteps.length} title="Download complete lesson PDF" aria-label="Download complete lesson PDF">{downloading?<LoaderCircle size={15} className="animate-spin"/>:<FileDown size={15}/>}</button>}
   </div>
  </header>
  <div className="tutor-edu-notebook-pages">
   {!visibleSteps.length
    ?<div className="tutor-edu-notebook-empty">Your teacher’s notes will appear here, one page at a time.</div>
    :visibleSteps.map((step,index)=>{
     const layout=layoutPage(step);
     const isCurrent=step.id===activeStepId||(isLive&&activeStepId==null&&index===visibleSteps.length-1);
     const isComplete=completedStepIds.includes(step.id)||(!isLive&&index<visibleSteps.length);
     return <article key={step.id} className="tutor-edu-notebook-page" data-writing={isCurrent?"true":"false"} data-complete={isComplete?"true":"false"} style={{aspectRatio:PAGE_WIDTH+"/"+layout.height}}>
      <div className="tutor-edu-notebook-margin"/>
      <div className="tutor-edu-notebook-paper-head">
       <span className="tutor-edu-notebook-kicker">TUTOR EDU · CLASS NOTES</span>
       <h3>{step.caption||"Lesson notes"}</h3>
       <span className="tutor-edu-notebook-page-no">PAGE {String(index+1).padStart(2,"0")}</span>
      </div>
      <BoardElementLayer step={step} layout={layout} animate={isCurrent}/>
      <div className="tutor-edu-notebook-paper-foot"><span>Read · understand · practise</span><span>{String(index+1).padStart(2,"0")} / {String(visibleSteps.length).padStart(2,"0")}</span></div>
     </article>;
    })}
  </div>
  <footer className="tutor-edu-notebook-footer"><span>AI-written · learner read-only</span><span>One complete lesson, page by page</span></footer>
 </section>;
}
