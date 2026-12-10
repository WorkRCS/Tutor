"use client";

import {Children,isValidElement,memo,useState,type ReactNode} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {Check,Copy,LoaderCircle,TerminalSquare} from "lucide-react";
import "katex/contrib/mhchem";
import TutorChart from "@/components/tutor-chart";
import TutorDiagram from "@/components/tutor-diagram";
import TutorCanvas from "@/components/tutor-canvas";

function VisualizationPending({label}:{label:string}){
  return <div className="tutor-visualization-pending my-4 flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-4 text-xs text-neutral-400" role="status">
    <LoaderCircle size={15} className="animate-spin text-sky-300"/>{label}
  </div>;
}

function highlightLine(line:string){
  const pattern=/(\/\/.*|#.*$)|("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|`(?:\\\\.|[^`\\\\])*`)|\\b(const|let|var|function|return|if|else|for|while|class|new|import|from|export|default|async|await|try|catch|throw|true|false|null|undefined|def|print|public|private|static|void|int|string|boolean|interface|type|extends|implements|package|using|namespace|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE)\\b|\\b\\d+(?:\\.\\d+)?\\b|\\b[A-Za-z_$][\\w$]*(?=\\s*\\()/gi;
  const output:ReactNode[]=[];let last=0;let match:RegExpExecArray|null;
  while((match=pattern.exec(line))!==null){
    if(match.index>last)output.push(line.slice(last,match.index));
    const token=match[0];const kind=match[1]?"comment":match[2]?"string":/^(true|false|null|undefined|\\d)/i.test(token)?"number":/^(SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE)$/i.test(token)?"keyword":"keyword";
    output.push(<span key={match.index} className={"tutor-token-"+kind}>{token}</span>);last=pattern.lastIndex;
  }
  if(last<line.length)output.push(line.slice(last));
  return output.length?output:" ";
}

function CodeBlock({language,code}:{language:string;code:string}){
  const [copied,setCopied]=useState(false);
  const copy=async()=>{
    try{
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(()=>setCopied(false),1400);
    }catch{}
  };
  return <div className="tutor-code-block my-4 min-w-0 overflow-hidden rounded-2xl border border-white/10">
    <div className="tutor-code-header flex items-center justify-between gap-3 border-b border-white/[0.08] px-3 py-2">
      <span className="flex min-w-0 items-center gap-2 text-[10px] font-semibold uppercase tracking-[.12em] text-neutral-400"><TerminalSquare size={13}/><span className="truncate">{language||"Code"}</span></span>
      <button type="button" onClick={()=>void copy()} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10px] text-neutral-400 transition hover:bg-white/[0.08] hover:text-neutral-100" aria-label="Copy code">
        {copied?<Check size={12}/>:<Copy size={12}/>} {copied?"Copied":"Copy"}
      </button>
    </div>
    <pre className="message-code-frame tutor-code-frame !my-0 !rounded-none !border-0 !bg-transparent"><code className={language?"language-"+language:undefined}>{code.split("\n").map((line,index)=><span className="tutor-code-line" key={index}>{highlightLine(line)}</span>)}</code></pre>
  </div>;
}

function TutorMarkdownView({content,isStreaming=false}:{content:string;isStreaming?:boolean}){
  return <ReactMarkdown
    remarkPlugins={[remarkGfm,remarkMath]}
    rehypePlugins={[rehypeKatex]}
    components={{
      code({className,children}){
        const language=/language-([a-zA-Z0-9_-]+)/.exec(className??"")?.[1]??"";
        const source=String(children).replace(/\n$/,"");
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
        return <code className={className}>{children}</code>;
      },
      pre({children}){
        const child=Children.toArray(children)[0];
        if(isValidElement(child)&&(child.type===TutorChart||child.type===TutorDiagram||child.type===TutorCanvas||child.type===VisualizationPending))return <>{children}</>;
        if(isValidElement(child)&&child.type==="code"){
          const props=child.props as {className?:string;children?:ReactNode};
          const language=/language-([a-zA-Z0-9_-]+)/.exec(props.className??"")?.[1]??"";
          const code=String(props.children??"").replace(/\n$/,"");
          return <CodeBlock language={language} code={code}/>;
        }
        return <pre className="message-code-frame">{children}</pre>;
      }
    }}
  >{content}</ReactMarkdown>;
}
const TutorMarkdown=memo(TutorMarkdownView);
export default TutorMarkdown;
