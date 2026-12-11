"use client";

import {Children,isValidElement,memo,useMemo,useState,type ReactNode} from "react";
import ReactMarkdown, {type Components} from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {Check,Copy,LoaderCircle,TerminalSquare} from "lucide-react";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/vs2015.css";
import "katex/contrib/mhchem";
import TutorChart from "@/components/tutor-chart";
import TutorDiagram from "@/components/tutor-diagram";
import TutorCanvas from "@/components/tutor-canvas";

const REMARK_PLUGINS=[remarkGfm,remarkMath];
const REHYPE_PLUGINS=[rehypeKatex];

function VisualizationPending({label}:{label:string}){
  return <div className="tutor-visualization-pending my-4 flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-4 text-xs text-neutral-400" role="status">
    <LoaderCircle size={15} className="animate-spin text-sky-300"/>{label}
  </div>;
}

const CodeBlock=memo(function CodeBlock({language,code,isStreaming=false}:{language:string;code:string;isStreaming?:boolean}){
  const [copied,setCopied]=useState(false);
  const copy=async()=>{
    try{
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(()=>setCopied(false),1400);
    }catch{}
  };
  const highlighted=useMemo(()=>{
    // Highlighting an ever-growing code block on every streamed token is
    // expensive. Render plain code while streaming, then highlight once complete.
    if(isStreaming)return null;
    const normalized=language.toLowerCase();
    if(normalized&&hljs.getLanguage(normalized)){
      return hljs.highlight(code,{language:normalized,ignoreIllegals:true}).value;
    }
    return hljs.highlightAuto(code).value;
  },[language,code,isStreaming]);
  const lineCount=useMemo(()=>Math.max(1,code.split("\n").length),[code]);

  return <div className="tutor-code-block my-4 min-w-0 overflow-hidden rounded-2xl border">
    <div className="tutor-code-header flex items-center justify-between gap-3 border-b px-3.5 py-2">
      <span className="flex min-w-0 items-center gap-2 text-[11px] font-medium tracking-[.04em]"><TerminalSquare size={13} className="shrink-0 opacity-75"/><span className="truncate">{language||"plaintext"}</span></span>
      <button type="button" onClick={()=>void copy()} className="tutor-code-copy inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] transition" aria-label="Copy code">
        {copied?<Check size={12}/>:<Copy size={12}/>} {copied?"Copied":"Copy"}
      </button>
    </div>
    <div className="tutor-code-editor flex min-w-0 overflow-x-auto">
      <div aria-hidden="true" className="tutor-code-gutter select-none py-3.5 pl-3 pr-2.5 text-right font-mono text-[12px] leading-[1.65]">
        {Array.from({length:lineCount},(_,index)=><span key={index} className="block">{index+1}</span>)}
      </div>
      <pre className="message-code-frame !my-0 !min-w-0 !flex-1 !rounded-none !border-0 !bg-transparent !py-3.5 !pl-3 !pr-4 !shadow-none">
        {highlighted!==null
          ?<code className={language?"hljs language-"+language:"hljs"} dangerouslySetInnerHTML={{__html:highlighted}}/>
          :<code className={language?"hljs language-"+language:"hljs"}>{code}</code>}
      </pre>
    </div>
  </div>;
});

function TutorMarkdownView({content,isStreaming=false}:{content:string;isStreaming?:boolean}){
  const components=useMemo<Components>(()=>({
    code({className,children}){
      return <code className={className}>{children}</code>;
    },
    pre({children}){
      const child=Children.toArray(children)[0];
      if(isValidElement(child)){
        const props=child.props as {className?:string;children?:ReactNode};
        const language=/language-([a-zA-Z0-9_-]+)/.exec(props.className??"")?.[1]??"";
        const source=String(props.children??"").replace(/\n$/,"");
        if(language==="chart"){
          if(isStreaming)return <VisualizationPending label="Building chart…"/>;
          try{return <TutorChart spec={JSON.parse(source)}/>;}
          catch{return <pre className="message-code-error">This chart data could not be rendered. Check the chart specification.</pre>;}
        }
        if(language==="mermaid"){
          if(isStreaming)return <VisualizationPending label="Building diagram…"/>;
          return <TutorDiagram source={source}/>;
        }
        if(language==="canvas"){
          if(isStreaming)return <VisualizationPending label="Building visual canvas…"/>;
          try{return <TutorCanvas value={JSON.parse(source)}/>;}
          catch{return <pre className="message-code-error">This visual canvas could not be parsed as valid JSON.</pre>;}
        }
        if(props.className?.includes("language-")||typeof props.children==="string"){
          return <CodeBlock language={language} code={source} isStreaming={isStreaming}/>;
        }
      }
      return <pre className="message-code-frame">{children}</pre>;
    }
  }),[isStreaming]);

  return <ReactMarkdown
    remarkPlugins={REMARK_PLUGINS}
    rehypePlugins={REHYPE_PLUGINS}
    components={components}
  >{content}</ReactMarkdown>;
}
const TutorMarkdown=memo(TutorMarkdownView);
export default TutorMarkdown;
