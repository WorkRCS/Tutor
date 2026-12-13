"use client";

import {useMemo} from "react";

type Point={x:number;y:number};
type TikzSeries={expression:string;start:number;end:number;color:string};
type TikzMarker={point:Point;label:string;color:string};
type TikzGraph={plot:TikzSeries;xMin:number;xMax:number;yMin:number;yMax:number;markers:TikzMarker[];title:string};

function evaluateExpression(source:string,x:number):number|null{
  const tokens=source.replace(/\\x\b/g,"x").match(/(?:\d+(?:\.\d*)?|\.\d+)|x|[()+*/^-]/g);
  if(!tokens||tokens.join("")!==source.replace(/\\x\b/g,"x").replace(/\s/g,""))return null;
  let index=0;
  const expression=():number|null=>{
    let value=term();
    while(value!==null&&(tokens[index]==="+"||tokens[index]==="-")){
      const operator=tokens[index++];
      const right=term();
      if(right===null)return null;
      value=operator==="+"?value+right:value-right;
    }
    return value;
  };
  const term=():number|null=>{
    let value=power();
    while(value!==null&&(tokens[index]==="*"||tokens[index]==="/")){
      const operator=tokens[index++];
      const right=power();
      if(right===null||(operator==="/"&&right===0))return null;
      value=operator==="*"?value*right:value/right;
    }
    return value;
  };
  const power=():number|null=>{
    let value=atom();
    if(value!==null&&tokens[index]==="^"){
      index++;
      const right=power();
      if(right===null)return null;
      value=value**right;
    }
    return value;
  };
  const atom=():number|null=>{
    const token=tokens[index++];
    if(token==="+"||token==="-"){
      const value=atom();
      return value===null?null:token==="-"?-value:value;
    }
    if(token==="("){
      const value=expression();
      if(tokens[index++]!==")")return null;
      return value;
    }
    if(token==="x")return x;
    const number=Number(token);
    return Number.isFinite(number)?number:null;
  };
  const value=expression();
  return index===tokens.length&&value!==null&&Number.isFinite(value)?value:null;
}

function parseTikzGraph(source:string):TikzGraph|null{
  if(source.length>12000||!/\\begin\s*\{\s*tikzpicture\s*\}/.test(source))return null;
  const plotMatch=/\\draw\s*\[([^\]]*)\]\s*plot\s*\(\s*\{\s*\\x\s*\}\s*,\s*\{\s*([\s\S]+?)\s*\}\s*\)/.exec(source);
  if(!plotMatch)return null;
  const domain=/domain\s*=\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)/.exec(plotMatch[1]);
  if(!domain)return null;
  const start=Number(domain[1]),end=Number(domain[2]);
  const expression=plotMatch[2].trim();
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||end-start>10000||evaluateExpression(expression,start)===null)return null;
  const axisLines=[...source.matchAll(/\\draw\s*\[([^\]]*)\]\s*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)\s*--\s*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/g)];
  const xAxis=axisLines.find(line=>Number(line[3])===0&&Number(line[5])===0);
  const yAxis=axisLines.find(line=>Number(line[2])===0&&Number(line[4])===0);
  const xMin=xAxis?Math.min(Number(xAxis[2]),Number(xAxis[4])):start;
  const xMax=xAxis?Math.max(Number(xAxis[2]),Number(xAxis[4])):end;
  const yMin=yAxis?Math.min(Number(yAxis[3]),Number(yAxis[5])):Math.min(...Array.from({length:101},(_,index)=>evaluateExpression(expression,start+(end-start)*index/100)??0));
  const yMax=yAxis?Math.max(Number(yAxis[3]),Number(yAxis[5])):Math.max(...Array.from({length:101},(_,index)=>evaluateExpression(expression,start+(end-start)*index/100)??0));
  if(!(xMax>xMin&&yMax>yMin)||![xMin,xMax,yMin,yMax].every(value=>Number.isFinite(value)&&Math.abs(value)<=1e9))return null;
  const markers:TikzMarker[]=[];
  for(const match of source.matchAll(/\\filldraw\s*\[([^\]]*)\]\s*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)[\s\S]*?node\s*\[[^\]]*\]\s*\{\$([^$]*)\$\}/g)){
    const color=/\b(red|green|blue|orange|purple|black)\b/.exec(match[1])?.[1]??"blue";
    markers.push({point:{x:Number(match[2]),y:Number(match[3])},label:match[4].trim(),color});
    if(markers.length===12)break;
  }
  const titleMatch=/\\node\s*\[[^\]]*\]\s*at\s*\([^)]*\)\s*\{\s*\$([^$]*)\$\s*\}/.exec(source);
  return {plot:{expression,start,end,color:/\b(red|green|blue|orange|purple|black)\b/.exec(plotMatch[1])?.[1]??"blue"},xMin,xMax,yMin,yMax,markers,title:titleMatch?.[1]?.trim()??""};
}

export function supportsTikzGraph(source:string){return parseTikzGraph(source)!==null;}

const colors:Record<string,string>={red:"#f87171",green:"#34d399",blue:"#60a5fa",orange:"#fb923c",purple:"#c084fc",black:"#e5e7eb"};
function labelText(value:string){return value.replace(/\\(?:dfrac|frac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,"$1/$2").replace(/\\left|\\right/g,"").replace(/\\,/g," ").replace(/[{}$]/g,"").replace(/\\/g,"").replace(/\s+/g," ").trim();}

export default function TutorTikzGraph({source}:{source:string}){
  const graph=useMemo(()=>parseTikzGraph(source),[source]);
  if(!graph)return null;
  const width=760,height=380,pad={left:62,right:24,top:26,bottom:42};
  const plotWidth=width-pad.left-pad.right,plotHeight=height-pad.top-pad.bottom;
  const x=(value:number)=>pad.left+(value-graph.xMin)/(graph.xMax-graph.xMin)*plotWidth;
  const y=(value:number)=>pad.top+(graph.yMax-value)/(graph.yMax-graph.yMin)*plotHeight;
  const curve=Array.from({length:241},(_,index)=>{
    const value=graph.plot.start+(graph.plot.end-graph.plot.start)*index/240;
    const output=evaluateExpression(graph.plot.expression,value);
    return output===null?null:[x(value),y(output)] as const;
  }).filter((point):point is readonly [number,number]=>point!==null&&Number.isFinite(point[0])&&Number.isFinite(point[1]));
  if(curve.length<2)return null;
  const path=curve.map((point,index)=>(index?"L":"M")+" "+point[0].toFixed(2)+" "+point[1].toFixed(2)).join(" ");
  const xTicks=Array.from({length:5},(_,index)=>graph.xMin+(graph.xMax-graph.xMin)*index/4);
  const yTicks=Array.from({length:5},(_,index)=>graph.yMin+(graph.yMax-graph.yMin)*index/4);
  const title=labelText(graph.title);
  return <figure className="tutor-chart tutor-tikz-graph my-5 min-w-0 overflow-hidden rounded-2xl p-3.5 sm:p-5" aria-label={title||"TikZ function graph"}>
    {title&&<figcaption className="mb-3 text-sm font-semibold"><mark className="tutor-mark-highlight is-yellow">{title}</mark></figcaption>}
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full" role="img" aria-label={title||"Function graph"}>
        {yTicks.map((tick,index)=><g key={"y"+index}><line x1={pad.left} y1={y(tick)} x2={width-pad.right} y2={y(tick)} stroke="var(--chart-grid)" strokeDasharray="4 5"/><text x={pad.left-10} y={y(tick)+4} textAnchor="end" fill="var(--chart-axis)" fontSize="11">{Number(tick.toPrecision(4))}</text></g>)}
        {xTicks.map((tick,index)=><g key={"x"+index}><line x1={x(tick)} y1={pad.top} x2={x(tick)} y2={height-pad.bottom} stroke="var(--chart-grid)" strokeDasharray="4 5"/><text x={x(tick)} y={height-pad.bottom+20} textAnchor="middle" fill="var(--chart-axis)" fontSize="11">{Number(tick.toPrecision(4))}</text></g>)}
        {graph.xMin<=0&&graph.xMax>=0&&<line x1={x(0)} y1={pad.top} x2={x(0)} y2={height-pad.bottom} stroke="var(--chart-axis)" strokeWidth="1.5"/>}
        {graph.yMin<=0&&graph.yMax>=0&&<line x1={pad.left} y1={y(0)} x2={width-pad.right} y2={y(0)} stroke="var(--chart-axis)" strokeWidth="1.5"/>}
        <path d={path} fill="none" stroke={colors[graph.plot.color]} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
        {graph.markers.filter(marker=>marker.point.x>=graph.xMin&&marker.point.x<=graph.xMax&&marker.point.y>=graph.yMin&&marker.point.y<=graph.yMax).map((marker,index)=>{
          const label=labelText(marker.label),labelX=x(marker.point.x)+8,labelY=y(marker.point.y)-9,labelWidth=Math.max(20,label.length*6.2+10);
          return <g key={index}>
            <circle cx={x(marker.point.x)} cy={y(marker.point.y)} r="5" fill={colors[marker.color]} stroke="var(--chart-surface)" strokeWidth="2"/>
            <rect x={labelX-4} y={labelY-13} width={labelWidth} height="18" rx="5" fill="#facc15" fillOpacity=".15" stroke="#facc15" strokeOpacity=".35"/>
            <text x={labelX+1} y={labelY} fill="#fde68a" fontSize="11">{label}</text>
          </g>;
        })}
        <text x={width-pad.right} y={height-pad.bottom+20} textAnchor="end" fill="var(--chart-label)" fontSize="12">x</text>
        <text x={pad.left-8} y={pad.top+5} textAnchor="end" fill="var(--chart-label)" fontSize="12">y</text>
      </svg>
    </div>
    <details className="tutor-tikz-source mt-3">
      <summary className="cursor-pointer text-xs text-neutral-400">View TikZ source</summary>
      <pre className="message-code-frame mt-2 max-h-72 overflow-auto"><code>{source}</code></pre>
    </details>
  </figure>;
}
