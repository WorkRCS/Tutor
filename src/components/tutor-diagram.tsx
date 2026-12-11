"use client";

import {useEffect,useId,useState} from "react";
import {LoaderCircle} from "lucide-react";

type RenderedDiagram={source:string;svg:string;failed:boolean};
type Props={source:string;defer?:boolean};

function escapeMermaidEdgeLabel(label:string){
  return label.trim()
    .replace(/&/g,"#38;")
    .replace(/₹/g,"#8377;")
    .replace(/\\/g,"#92;")
    .replace(/"/g,"#quot;")
    .replace(/</g,"#60;")
    .replace(/>/g,"#62;")
    .replace(/\|/g,"#124;");
}

function stripIncompleteTrailingEdges(source:string){
  return source.replace(/[ \t]*(?:-->|==>|-\.->)[ \t]*(?:\|[^|\r\n]*\|?)?[ \t]*$/gm,"");
}

function normalizeMermaidSource(source:string){
  const cleaned=stripIncompleteTrailingEdges(
    source.replace(/\r\n?/g,"\n")
  );
  return cleaned.replace(/(-->|==>|-\.->)[ \t]*\|[ \t]*([^|\r\n]*?)[ \t]*\|[ \t]*/g,(_match,arrow:string,label:string)=>{
    const encoded=escapeMermaidEdgeLabel(label);
    if(arrow==="==>")return " == "+encoded+" ==> ";
    if(arrow==="-.->")return " -. "+encoded+" .-> ";
    return " -- "+encoded+" --> ";
  }).replace(/₹/g,"#8377;").trim();
}

function removeMermaidEdgeLabels(source:string){
  return stripIncompleteTrailingEdges(source.replace(/(-->|==>|-\.->)[ \t]*\|[^|\r\n]*\|[ \t]*/g,"$1 ")).replace(/₹/g,"#8377;");
}

export default function TutorDiagram({source,defer=false}:Props){
  const id="tutor-diagram-"+useId().replace(/[^a-zA-Z0-9_-]/g,"");
  const [rendered,setRendered]=useState<RenderedDiagram>({source:"",svg:"",failed:false});
  const [theme,setTheme]=useState<"light"|"dark">("dark");
  useEffect(()=>{
    const root=document.documentElement;
    const syncTheme=()=>setTheme(root.dataset.theme==="light"?"light":"dark");
    syncTheme();
    const observer=new MutationObserver(syncTheme);
    observer.observe(root,{attributes:true,attributeFilter:["data-theme"]});
    return()=>observer.disconnect();
  },[]);

  useEffect(()=>{
    if(defer)return;
    let cancelled=false;
    void import("mermaid").then(async({default:mermaid})=>{
      mermaid.initialize({
        startOnLoad:false,
        securityLevel:"strict",
        theme:theme==="light"?"default":"dark",
        fontFamily:"Inter, ui-sans-serif, system-ui, sans-serif",
        flowchart:{htmlLabels:false,curve:"basis"},
        sequence:{useMaxWidth:true},
        themeVariables:{
          darkMode:theme!=="light",
          background:theme==="light"?"#fbfcff":"#111720",
          primaryColor:theme==="light"?"#e8eef8":"#26364b",
          primaryTextColor:theme==="light"?"#192941":"#edf2fb",
          primaryBorderColor:theme==="light"?"#8da4c3":"#667f9f",
          lineColor:theme==="light"?"#58749b":"#91a8c9",
          secondaryColor:theme==="light"?"#f0f4fa":"#202a38",
          tertiaryColor:theme==="light"?"#e6edf7":"#1a2230",
          fontSize:"14px"
        }
      });
      const normalized=normalizeMermaidSource(source);
      const candidates=Array.from(new Set([source,normalized,removeMermaidEdgeLabels(source)].filter(Boolean)));
      for(let index=0;index<candidates.length;index++){
        const candidate=candidates[index];
        try{
          const result=await mermaid.render(id+"-attempt-"+index,candidate);
          if(!cancelled)setRendered({source,svg:result.svg,failed:false});
          return;
        }catch{
          // Try documented middle-edge labels, then preserve graph structure without labels.
        }
      }
      if(!cancelled)setRendered({source,svg:"",failed:true});
    }).catch(()=>{
      if(!cancelled)setRendered({source,svg:"",failed:true});
    });
    return()=>{cancelled=true;};
  },[id,source,defer,theme]);

  const current=rendered.source===source?rendered:null;
  return <figure
    className="tutor-diagram my-4 min-w-0 overflow-x-auto rounded-2xl border border-white/10 bg-[#111720] p-3 sm:p-4"
    data-export-ready={current&&!defer?"true":"false"}
    data-export-error={current?.failed?"true":undefined}
  >
    {current?.failed
      ?<div className="space-y-2"><p className="text-xs text-amber-300">The diagram syntax could not be repaired automatically. The original diagram source is included below.</p><pre className="message-code-frame"><code>{source}</code></pre></div>
      :!current?.svg
        ?<div className="flex items-center gap-2 py-4 text-xs text-neutral-400"><LoaderCircle size={14} className="animate-spin"/> {defer?"Finishing diagram…":"Preparing diagram…"}</div>
        :<div className="mx-auto w-full [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{__html:current.svg}}/>
    }
  </figure>;
}
