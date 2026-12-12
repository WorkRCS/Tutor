"use client";

import {useMemo} from "react";

type Series={name?:string;values:number[]};
type FlowNode={id:string;label:string};
type FlowEdge={from:string;to:string;label?:string};
export type ChartSpec={type?:"bar"|"line"|"area"|"pie"|"flow";title?:string;description?:string;labels?:string[];series?:Series[];nodes?:FlowNode[];edges?:FlowEdge[];xLabel?:string;yLabel?:string};

const palette=["#91b7ff","#a99aea","#7dd8c5","#f4c77a","#f29aab","#83c8ed"];

function polar(cx:number,cy:number,r:number,angle:number){const rad=(angle-90)*Math.PI/180;return {x:cx+r*Math.cos(rad),y:cy+r*Math.sin(rad)};}
function arcPath(cx:number,cy:number,r:number,start:number,end:number){
  const a=polar(cx,cy,r,end),b=polar(cx,cy,r,start);
  return "M "+cx+" "+cy+" L "+b.x+" "+b.y+" A "+r+" "+r+" 0 "+(end-start>180?1:0)+" 1 "+a.x+" "+a.y+" Z";
}

export default function TutorChart({spec}:{spec:ChartSpec}){
  const data=useMemo(()=>{
    const safeLabels=Array.isArray(spec.labels)?spec.labels.slice(0,24).map(String):[];
    const series=Array.isArray(spec.series)?spec.series.slice(0,6).map(item=>({
      name:String(item.name??"Series"),
      values:Array.isArray(item.values)?item.values.slice(0,safeLabels.length).map(value=>Number(value)||0):[]
    })):[];
    return {labels:safeLabels,series};
  },[spec]);
  if(spec.type==="flow"&&spec.nodes?.length){
    const nodes=spec.nodes.slice(0,9),height=nodes.length*78+30;
    const positions=new Map(nodes.map((node,index)=>[node.id,{x:380,y:28+index*78}]));
    const edges:FlowEdge[]=spec.edges?.length?spec.edges:nodes.slice(1).map((node,index)=>({from:nodes[index].id,to:node.id}));
    return <figure className="tutor-chart my-5 min-w-0 overflow-hidden rounded-2xl p-3.5 sm:p-5">
      {spec.title&&<figcaption className="mb-3 text-sm font-semibold text-neutral-100">{spec.title}</figcaption>}
      {spec.description&&<p className="mb-3 text-xs text-neutral-400">{spec.description}</p>}
      <svg viewBox={`0 0 760 ${height}`} className="w-full min-w-[340px]" role="img" aria-label={spec.title||"Process diagram"}>
        {edges.map((edge,index)=>{const from=positions.get(edge.from),to=positions.get(edge.to);if(!from||!to)return null;const startY=from.y+52,endY=to.y;return <g key={edge.from+"-"+edge.to+"-"+index}><path d={`M ${from.x} ${startY} L ${to.x} ${endY-7}`} stroke="var(--chart-flow-line)" strokeWidth="2" fill="none"/><path d={`M ${to.x-5} ${endY-14} L ${to.x} ${endY-6} L ${to.x+5} ${endY-14}`} stroke="var(--chart-flow-line)" strokeWidth="2" fill="none"/>{edge.label&&<text x={from.x+15} y={(startY+endY)/2} fill="var(--chart-muted)" fontSize="10">{edge.label}</text>}</g>;})}
        {nodes.map((node,index)=>{const point=positions.get(node.id)!;return <g key={node.id}><rect x="175" y={point.y} width="410" height="52" rx="13" fill="var(--chart-node)" stroke="var(--chart-node-border)" strokeOpacity=".5"/><circle cx="198" cy={point.y+26} r="12" fill="var(--chart-index-bg)" fillOpacity=".2"/><text x="198" y={point.y+30} textAnchor="middle" fill="var(--chart-index-text)" fontSize="11">{index+1}</text><text x="380" y={point.y+31} textAnchor="middle" fill="var(--chart-label)" fontSize="13">{node.label.length>48?node.label.slice(0,45)+"…":node.label}</text></g>;})}
      </svg>
    </figure>;
  }
  if(!data.labels.length||!data.series.length)return <pre className="message-chart-error">Chart needs labels and at least one data series.</pre>;
  const allValues=data.series.flatMap(item=>item.values).filter(Number.isFinite);
  const minimum=Math.min(0,...allValues),maximum=Math.max(1,...allValues);
  const yMin=spec.type==="pie"?0:minimum;
  const yMax=spec.type==="pie"?maximum:maximum+(maximum-minimum||1)*0.12;
  const y=(value:number)=>306-((value-yMin)/(yMax-yMin||1))*246;
  const x=(index:number)=>74+index*(630/Math.max(1,data.labels.length-1));
  const chartType=spec.type??"bar";
  return <figure className="tutor-chart my-5 min-w-0 overflow-hidden rounded-2xl p-3.5 sm:p-5" aria-label={spec.title||"Data visualization"} data-chart-type={chartType}>
    <figcaption className="mb-3">
      {spec.title&&<h3 className="text-sm font-semibold text-neutral-100">{spec.title}</h3>}
      {spec.description&&<p className="mt-1 text-xs leading-5 text-neutral-400">{spec.description}</p>}
    </figcaption>
    {chartType==="pie"?<div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <svg viewBox="0 0 320 320" className="h-auto w-full max-w-[260px]" role="img" aria-label={spec.title||"Pie chart"}>
        {data.series[0].values.map((value,index)=>{
          const total=data.series[0].values.reduce((sum,item)=>sum+Math.max(0,item),0)||1;
          const start=data.series[0].values.slice(0,index).reduce((sum,item)=>sum+Math.max(0,item),0)/total*360;
          const end=start+Math.max(0,value)/total*360;
          return <path key={index} d={arcPath(160,160,128,start,end)} fill={palette[index%palette.length]} stroke="var(--chart-surface)" strokeWidth="3"><title>{data.labels[index]}: {value}</title></path>;
        })}
        <circle cx="160" cy="160" r="66" fill="#141a23"/>
        <text x="160" y="155" textAnchor="middle" fill="var(--chart-label)" fontSize="15" fontWeight="600">Total</text>
        <text x="160" y="178" textAnchor="middle" fill="var(--chart-muted)" fontSize="14">{data.series[0].values.reduce((sum,value)=>sum+value,0).toLocaleString()}</text>
      </svg>
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-2">
        {data.labels.map((label,index)=><div key={label+index} className="flex items-center gap-2 text-xs"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{background:palette[index%palette.length]}}/><span className="min-w-0 flex-1 truncate text-neutral-300">{label}</span><span className="tabular-nums text-neutral-100">{data.series[0].values[index]?.toLocaleString()}</span></div>)}
      </div>
    </div>:<div className="w-full overflow-x-auto">
      <svg viewBox="0 0 760 360" className="min-w-[380px] w-full" role="img" aria-label={spec.title||chartType+" chart"}>
        {[0,1,2,3,4].map(i=>{
          const value=yMin+(yMax-yMin)*i/4;
          return <g key={i}><line x1="74" y1={306-i*61.5} x2="714" y2={306-i*61.5} stroke="var(--chart-grid)" strokeDasharray="4 5"/><text x="62" y={310-i*61.5} fill="var(--chart-axis)" fontSize="10" textAnchor="end">{value.toLocaleString(undefined,{maximumFractionDigits:1})}</text></g>;
        })}
        {chartType==="bar"?data.series.map((item,seriesIndex)=>{
          const groupWidth=630/data.labels.length,barWidth=Math.min(38,groupWidth/(data.series.length+1));
          return item.values.map((value,index)=>{
            const bw=barWidth*.82,x0=74+index*groupWidth+groupWidth/2-(data.series.length*barWidth)/2+seriesIndex*barWidth;
            const top=y(value);
            return <g key={seriesIndex+"-"+index}><rect x={x0} y={top} width={bw} height={Math.max(1,306-top)} rx="5" fill={palette[seriesIndex%palette.length]} opacity=".9"><title>{item.name}: {value}</title></rect></g>;
          });
        }):data.series.map((item,index)=>{
          const points=item.values.map((value,i)=>[x(i),y(value)] as const);
          const d=points.map((point,i)=>(i?"L":"M")+" "+point[0]+" "+point[1]).join(" ");
          return <g key={item.name+index}>
            {chartType==="area"&&<path d={d+" L "+points[points.length-1]?.[0]+" 306 L "+points[0]?.[0]+" 306 Z"} fill={palette[index%palette.length]} opacity=".12"/>}
            <path d={d} fill="none" stroke={palette[index%palette.length]} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"/>
            {points.map((point,pointIndex)=><circle key={pointIndex} cx={point[0]} cy={point[1]} r="4.5" fill={palette[index%palette.length]} stroke="var(--chart-surface)" strokeWidth="2"><title>{data.labels[pointIndex]}: {item.values[pointIndex]}</title></circle>)}
          </g>;
        })}
        {data.labels.map((label,index)=>{
          const groupWidth=630/data.labels.length;
          return <text key={label+index} x={chartType==="bar"?74+index*groupWidth+groupWidth/2:x(index)} y="330" fill="var(--chart-axis)" fontSize="10" textAnchor="middle">{label.length>12?label.slice(0,11)+"…":label}</text>;
        })}
        {spec.yLabel&&<text transform="translate(17 184) rotate(-90)" textAnchor="middle" fill="var(--chart-axis)" fontSize="10">{spec.yLabel}</text>}
      </svg>
    </div>}
    {spec.xLabel&&<p className="mt-1 text-center text-[10px] text-neutral-500">{spec.xLabel}</p>}
    {data.series.length>1&&<div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">{data.series.map((item,index)=><span key={item.name+index} className="inline-flex items-center gap-2 text-[11px] text-neutral-400"><span className="h-2 w-2 rounded-full" style={{background:palette[index%palette.length]}}/>{item.name}</span>)}</div>}

  </figure>;
}
