"use client";

import {Children,isValidElement,memo,useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import ReactMarkdown, {type Components} from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {Check,Copy,LoaderCircle,TerminalSquare} from "lucide-react";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/vs2015.css";
import "katex/contrib/mhchem";
import type {ChatSource} from "@/lib/types";
import TutorChart from "@/components/tutor-chart";
import TutorDiagram from "@/components/tutor-diagram";
import TutorCanvas from "@/components/tutor-canvas";

const REMARK_PLUGINS=[remarkGfm,remarkMath];
const REHYPE_PLUGINS=[rehypeKatex];
const EMPTY_SOURCES:ChatSource[]=[];

function normalizeImportantHighlights(markdown:string){
  // Support a lightweight ==highlight== marker while leaving inline/fenced code untouched.
  return markdown.split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part,index)=>index%2===0?part.replace(/==([^=\n]+)==/g,"**$1**"):part)
    .join("");
}

function VisualizationPending({label}:{label:string}){
  return <div className="tutor-visualization-pending my-4 flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-4 text-xs text-neutral-400" role="status">
    <LoaderCircle size={15} className="animate-spin text-sky-300"/>{label}
  </div>;
}

const CodeBlock=memo(function CodeBlock({language,code,isStreaming=false}:{language:string;code:string;isStreaming?:boolean}){
  const [copied,setCopied]=useState(false);
  const copyTimerRef=useRef<number|null>(null);
  useEffect(()=>()=>{if(copyTimerRef.current!==null)window.clearTimeout(copyTimerRef.current);},[]);
  const copy=async()=>{
    try{
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if(copyTimerRef.current!==null)window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current=window.setTimeout(()=>{copyTimerRef.current=null;setCopied(false);},1400);
    }catch{setCopied(false);}
  };
  const highlighted=useMemo(()=>{
    // Avoid repeatedly highlighting an unfinished stream; highlight it once complete.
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
      <button type="button" onClick={()=>void copy()} disabled={isStreaming} className="tutor-code-copy inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] transition disabled:cursor-not-allowed disabled:opacity-45" aria-label="Copy code" title="Copy code">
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

function TutorMarkdownView({content,isStreaming=false,sources=EMPTY_SOURCES}:{content:string;isStreaming?:boolean;sources?:ChatSource[]}){
  const components=useMemo<Components>(()=>({
    code({className,children}){
      return <code className={className}>{children}</code>;
    },
    strong({children}){
      return <strong className="tutor-important-text">{children}</strong>;
    },
    mark({children}){
      return <mark className="tutor-mark-highlight">{children}</mark>;
    },
    a({href,children}){
      const sourceIndex=sources.findIndex(source=>source.url===href);
      const label=Children.toArray(children).map(child=>typeof child==="string"?child:"").join("").trim();
      if(sourceIndex>=0&&/^\[?\d+\]?$/.test(label)){
        return <a href={href} target="_blank" rel="noreferrer" className="tutor-inline-citation" title={sources[sourceIndex].title+" · "+sources[sourceIndex].domain}><sup>{sourceIndex+1}</sup></a>;
      }
      const external=!!href&&/^https?:\/\//i.test(href);
      return <a href={href} target={external?"_blank":undefined} rel={external?"noreferrer":undefined}>{children}</a>;
    },
    table({children}){
      return <div className="tutor-markdown-table-scroll"><table className="tutor-markdown-table">{children}</table></div>;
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
  }),[isStreaming,sources]);

  const renderedContent=useMemo(()=>normalizeImportantHighlights(content),[content]);
  return <ReactMarkdown
    remarkPlugins={REMARK_PLUGINS}
    rehypePlugins={REHYPE_PLUGINS}
    components={components}
  >{renderedContent}</ReactMarkdown>;
}
const TutorMarkdown=memo(TutorMarkdownView);
export default TutorMarkdown;
