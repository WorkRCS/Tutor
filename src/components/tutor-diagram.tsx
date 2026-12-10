"use client";

import {useEffect,useId,useState} from "react";
import {LoaderCircle} from "lucide-react";

type Props={source:string};

export default function TutorDiagram({source}:Props){
  const id="tutor-diagram-"+useId().replace(/[^a-zA-Z0-9_-]/g,"");
  const [svg,setSvg]=useState("");
  const [failed,setFailed]=useState(false);

  useEffect(()=>{
    let cancelled=false;
    setSvg("");
    setFailed(false);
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
      const result=await mermaid.render(id,source);
      if(!cancelled)setSvg(result.svg);
    }).catch(()=>{if(!cancelled)setFailed(true);});
    return()=>{cancelled=true;};
  },[id,source]);

  if(failed)return <pre className="message-code-frame"><code>{source}</code></pre>;
  return <figure className="tutor-diagram my-4 min-w-0 overflow-x-auto rounded-2xl border border-white/10 bg-[#111720] p-3 sm:p-4">
    {!svg&&<div className="flex items-center gap-2 py-4 text-xs text-neutral-400"><LoaderCircle size={14} className="animate-spin"/> Preparing diagram…</div>}
    {svg&&<div className="mx-auto w-full [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{__html:svg}}/>}
  </figure>;
}
