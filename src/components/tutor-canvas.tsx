"use client";

import TutorChart,{type ChartSpec} from "@/components/tutor-chart";
import TutorDiagram from "@/components/tutor-diagram";

type CanvasBlock=
  |{type:"metric";label:string;value:string;change?:string;detail?:string}
  |{type:"cards";items:Array<{title:string;description?:string;value?:string;label?:string}>}
  |{type:"table";columns:string[];rows:Array<Array<string|number>>}
  |{type:"steps";items:Array<string|{title:string;description?:string}>}
  |{type:"callout";title?:string;text:string;tone?:"info"|"success"|"warning"|"danger"}
  |{type:"chart";spec:ChartSpec}
  |{type:"diagram";source:string};
type CanvasSpec={title?:string;subtitle?:string;blocks:CanvasBlock[]};

function textValue(value:unknown,max=500):string{
  return (typeof value==="string"||typeof value==="number"?String(value):"").slice(0,max);
}
function record(value:unknown):value is Record<string,unknown>{
  return !!value&&typeof value==="object"&&!Array.isArray(value);
}
function normalize(value:unknown):CanvasSpec|null{
  if(!record(value)||!Array.isArray(value.blocks))return null;
  const blocks:CanvasBlock[]=[];
  for(const item of value.blocks.slice(0,8)){
    if(!record(item)||typeof item.type!=="string")continue;
    if(item.type==="metric"&&textValue(item.label)&&textValue(item.value)){
      blocks.push({type:"metric",label:textValue(item.label,80),value:textValue(item.value,100),change:textValue(item.change,80),detail:textValue(item.detail,180)});
    }else if(item.type==="cards"&&Array.isArray(item.items)){
      const items=item.items.slice(0,6).filter(record).map(card=>({
        title:textValue(card.title,100)||"Detail",description:textValue(card.description,240),
        value:textValue(card.value,100),label:textValue(card.label,60)
      }));
      if(items.length)blocks.push({type:"cards",items});
    }else if(item.type==="table"&&Array.isArray(item.columns)&&Array.isArray(item.rows)){
      const columns=item.columns.slice(0,8).map(column=>textValue(column,80));
      const rows=item.rows.slice(0,14).filter(Array.isArray).map(row=>row.slice(0,columns.length).map(cell=>textValue(cell,180)));
      if(columns.length&&rows.length)blocks.push({type:"table",columns,rows});
    }else if(item.type==="steps"&&Array.isArray(item.items)){
      const items=item.items.slice(0,10).map(step=>record(step)?{title:textValue(step.title,120),description:textValue(step.description,220)}:textValue(step,220)).filter(step=>typeof step==="string"?!!step:!!step.title);
      if(items.length)blocks.push({type:"steps",items});
    }else if(item.type==="callout"&&textValue(item.text)){
      const tone=item.tone==="success"||item.tone==="warning"||item.tone==="danger"?item.tone:"info";
      blocks.push({type:"callout",title:textValue(item.title,100),text:textValue(item.text,500),tone});
    }else if(item.type==="chart"&&record(item.spec)){
      blocks.push({type:"chart",spec:item.spec as ChartSpec});
    }else if(item.type==="diagram"&&textValue(item.source,6000)){
      blocks.push({type:"diagram",source:textValue(item.source,6000)});
    }
  }
  if(!blocks.length)return null;
  return {title:textValue(value.title,120),subtitle:textValue(value.subtitle,240),blocks};
}

export default function TutorCanvas({value,defer=false}:{value:unknown;defer?:boolean}){
  const spec=normalize(value);
  if(!spec)return <div className="message-code-error">This visual canvas has an invalid or unsupported structure.</div>;
  return <section className="tutor-canvas my-5 min-w-0 space-y-4" data-export-ready={defer?"false":"true"} aria-label={spec.title||"Structured visual answer"}>
    {(spec.title||spec.subtitle)&&<header className="tutor-canvas-header">
      {spec.title&&<h3 className="text-base font-semibold tracking-tight text-neutral-100">{spec.title}</h3>}
      {spec.subtitle&&<p className="mt-1 text-xs leading-5 text-neutral-400">{spec.subtitle}</p>}
    </header>}
    <div className="tutor-canvas-body space-y-3">
      {spec.blocks.map((block,index)=>{
        if(block.type==="metric")return <article key={index} className="tutor-canvas-metric min-w-0 rounded-2xl border border-white/10 bg-white/[0.035] p-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">{block.label}</p>
          <div className="mt-2 flex flex-wrap items-baseline gap-2"><strong className="text-2xl font-semibold tracking-tight text-neutral-100">{block.value}</strong>{block.change&&<span className="text-xs font-medium text-emerald-300">{block.change}</span>}</div>
          {block.detail&&<p className="mt-2 text-xs leading-5 text-neutral-400">{block.detail}</p>}
        </article>;
        if(block.type==="cards")return <div key={index} className="grid min-w-0 gap-2 sm:grid-cols-2">
          {block.items.map((item,cardIndex)=><article key={cardIndex} className="tutor-canvas-card min-w-0 rounded-2xl border border-white/10 bg-white/[0.035] p-4">
            {item.label&&<p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-sky-300">{item.label}</p>}
            <h4 className="text-sm font-semibold text-neutral-100">{item.title}</h4>
            {item.value&&<p className="mt-2 text-lg font-semibold text-neutral-100">{item.value}</p>}
            {item.description&&<p className="mt-2 break-words text-xs leading-5 text-neutral-400">{item.description}</p>}
          </article>)}
        </div>;
        if(block.type==="table")return <div key={index} className="tutor-canvas-table overflow-x-auto rounded-2xl border border-white/10">
          <table className="w-full min-w-full border-collapse text-left text-xs">
            <thead><tr>{block.columns.map((column,columnIndex)=><th key={columnIndex} className="whitespace-nowrap border-b border-white/10 bg-white/[0.055] px-3 py-3 font-semibold text-neutral-200">{column}</th>)}</tr></thead>
            <tbody>{block.rows.map((row,rowIndex)=><tr key={rowIndex} className="border-b border-white/[0.07] last:border-0">{block.columns.map((_,columnIndex)=><td key={columnIndex} className="min-w-24 px-3 py-3 align-top leading-5 text-neutral-300">{row[columnIndex]??"—"}</td>)}</tr>)}</tbody>
          </table>
        </div>;
        if(block.type==="steps")return <ol key={index} className="tutor-canvas-steps space-y-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025]">
          {block.items.map((step,stepIndex)=>{
            const title=typeof step==="string"?step:step.title;
            const description=typeof step==="string"?"":step.description;
            return <li key={stepIndex} className="flex min-w-0 gap-3 border-b border-white/[0.07] p-3.5 last:border-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-sky-300/10 text-xs font-semibold text-sky-200">{stepIndex+1}</span>
              <span className="min-w-0 flex-1"><strong className="block text-xs font-semibold text-neutral-100">{title}</strong>{description&&<span className="mt-1 block text-xs leading-5 text-neutral-400">{description}</span>}</span>
            </li>;
          })}
        </ol>;
        if(block.type==="callout")return <aside key={index} className={"tutor-canvas-callout rounded-2xl border p-4 "+(block.tone==="success"?"border-emerald-300/20 bg-emerald-300/[0.07]":block.tone==="danger"?"border-rose-300/25 bg-rose-300/[0.08]":block.tone==="warning"?"border-amber-300/20 bg-amber-300/[0.07]":"border-sky-300/20 bg-sky-300/[0.07]")}>
          {block.title&&<h4 className="mb-1 text-xs font-semibold text-neutral-100">{block.title}</h4>}
          <p className="text-xs leading-5 text-neutral-300">{block.text}</p>
        </aside>;
        if(block.type==="chart")return <TutorChart key={index} spec={block.spec}/>;
        return <TutorDiagram key={index} source={block.source} defer={defer}/>;
      })}
    </div>
  </section>;
}
