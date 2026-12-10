"use client";

import {useEffect,useId,useState} from "react";
import {LoaderCircle} from "lucide-react";

type RenderedDiagram={source:string;svg:string;failed:boolean};
type Props={source:string};

function normalizeMermaidSource(source:string){
  return source
    .replace(/₹/g,"#8377;")
    .replace(/-->\s*\|([^|\r\n]+)\|\s*/g,(_match,label:string)=>{
      const safe=label.trim().replace(/\\/g,"\\\\").replace(/"/g,'\\"');
      return ' -- "'+safe+'" --> ';
    })
    .replace(/\s*(?:-->|==>|-\.->)\s*(?:\|[^|\r\n]*)?\s*$/gm,"");
}
export default function TutorDiagram({source}:Props){
  const id="tutor-diagram-"+useId().replace(/[^a-zA-Z0-9_-]/g,"");
  const [rendered,setRendered]=useState<RenderedDiagram>({source:"",svg:"",failed:false});

  useEffect(()=>{
    let cancelled=false;
    void import("mermaid").then(async({default:mermaid})=>{
      mermaid.initialize({
        startOnLoad:false,
        securityLevel:"strict",
        theme:"dark",
        fontFamily:"Inter, ui-sans-serif, system-ui, sans-serif",
        flowchart:{htmlLabels:false,curve:"basis"},
        sequence:{useMaxWidth:true},
        themeVariables:{
          darkMode:true,
          background:"#111720",
          primaryColor:"#26364b",
          primaryTextColor:"#edf2fb",
          primaryBorderColor:"#667f9f",
          lineColor:"#91a8c9",
          secondaryColor:"#202a38",
          tertiaryColor:"#1a2230",
          fontSize:"14px"
        }
      });
      const candidates=[source,normalizeMermaidSource(source)];
      for(let index=0;index<candidates.length;index++){
        const candidate=candidates[index];
        try{
          const result=await mermaid.render(id+(index?"-safe":""),candidate);
          if(!cancelled)setRendered({source,svg:result.svg,failed:false});
          return;
        }catch{
          // Retry once with Unicode currency and labelled-edge syntax normalized.
        }
      }
      if(!cancelled)setRendered({source,svg:"",failed:true});
    }).catch(()=>{
      if(!cancelled)setRendered({source,svg:"",failed:true});
    });
    return()=>{cancelled=true;};
  },[id,source]);

  const current=rendered.source===source?rendered:null;
  return <figure
    className="tutor-diagram my-4 min-w-0 overflow-x-auto rounded-2xl border border-white/10 bg-[#111720] p-3 sm:p-4"
    data-export-ready={current?"true":"false"}
    data-export-error={current?.failed?"true":undefined}
  >
    {current?.failed
      ?<div className="space-y-2"><p className="text-xs text-amber-300">The diagram syntax could not be repaired automatically. The original diagram source is included below.</p><pre className="message-code-frame"><code>{source}</code></pre></div>
      :!current?.svg
        ?<div className="flex items-center gap-2 py-4 text-xs text-neutral-400"><LoaderCircle size={14} className="animate-spin"/> Preparing diagram…</div>
        :<div className="mx-auto w-full [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{__html:current.svg}}/>
    }
  </figure>;
}
