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
import TutorTikzGraph,{supportsTikzGraph} from "@/components/tutor-tikz-graph";

type MarkerNode={type:string;value?:string;children?:MarkerNode[];data?:{hName?:string;hProperties?:Record<string,string>}};
const EMPTY_SOURCES:ChatSource[]=[];

function remarkTutorMarkers(){
  return (tree:MarkerNode)=>{
    const visit=(parent:MarkerNode)=>{
      if(!Array.isArray(parent.children))return;
      const next:MarkerNode[]=[];
      for(const node of parent.children){
        if(node.type==="text"&&typeof node.value==="string"){
          const pattern=/(==[^=\n]+==|!![^!\n]+!!|\+\+[^+\n]+\+\+|\^\^[^^\n]+\^\^)/g;
          let cursor=0,match:RegExpExecArray|null;
          while((match=pattern.exec(node.value))!==null){
            if(match.index>cursor)next.push({type:"text",value:node.value.slice(cursor,match.index)});
            const token=match[0],body=token.slice(2,-2);
            if(token.startsWith("^^")){
              next.push({type:"emphasis",data:{hName:"u",hProperties:{"data-tutor-underline":"true"}},children:[{type:"text",value:body}]});
            }else{
              const tone=token.startsWith("!!")?"red":token.startsWith("++")?"green":"yellow";
              next.push({type:"strong",data:{hName:"mark",hProperties:{"data-tone":tone}},children:[{type:"text",value:body}]});
            }
            cursor=match.index+token.length;
          }
          if(cursor<node.value.length)next.push({type:"text",value:node.value.slice(cursor)});
          if(cursor===0)next.push(node);
        }else{
          visit(node);
          next.push(node);
        }
      }
      parent.children=next;
    };
    visit(tree);
  };
}
const REMARK_PLUGINS=[remarkGfm,remarkMath,remarkTutorMarkers];
const REHYPE_PLUGINS=[rehypeKatex];

function normalizeLatexDelimiters(content:string){
  let output="",index=0;
  while(index<content.length){
    const lineStart=index===0||content[index-1]==="\n";
    if(lineStart){
      const lineEnd=content.indexOf("\n",index);
      const end=lineEnd===-1?content.length:lineEnd+1;
      const line=content.slice(index,lineEnd===-1?content.length:lineEnd);
      const opening=/^ {0,3}(`{3,}|~{3,})/.exec(line);
      if(opening){
        const fence=opening[1],marker=fence[0],minimum=fence.length;
        output+=content.slice(index,end);
        index=end;
        while(index<content.length){
          const closingEnd=content.indexOf("\n",index);
          const next=closingEnd===-1?content.length:closingEnd+1;
          const closingLine=content.slice(index,closingEnd===-1?content.length:closingEnd);
          output+=content.slice(index,next);
          index=next;
          if(new RegExp("^ {0,3}"+marker+"{"+minimum+",}[ \\t]*$").test(closingLine))break;
        }
        continue;
      }
    }

    if(content[index]==="`"){
      const run=content.slice(index).match(/^`+/)?.[0]??"`";
      let closing=-1;
      for(let cursor=index+run.length;cursor<content.length;cursor++){
        if(content[cursor]!=="`")continue;
        const candidate=content.slice(cursor).match(/^`+/)?.[0]??"`";
        if(candidate.length===run.length){closing=cursor;break;}
        cursor+=candidate.length-1;
      }
      const end=closing===-1?content.length:closing+run.length;
      output+=content.slice(index,end);
      index=end;
      continue;
    }

    const display=content.startsWith("\\[",index);
    const inline=content.startsWith("\\(",index);
    if(display||inline){
      let precedingSlashes=0;
      for(let cursor=index-1;cursor>=0&&content[cursor]==="\\";cursor--)precedingSlashes++;
      const closing=display?"\\]":"\\)";
      const end=precedingSlashes%2===0?content.indexOf(closing,index+2):-1;
      if(end!==-1){
        const expression=content.slice(index+2,end).trim();
        output+=display?"\n$$\n"+expression+"\n$$\n":"$"+expression+"$";
        index=end+2;
        continue;
      }
    }

    output+=content[index];
    index++;
  }
  return output;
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
    mark({children,...props}){
      const tone=(props as {"data-tone"?:string})["data-tone"];
      const safeTone=tone==="red"||tone==="green"?"is-"+tone:"is-yellow";
      return <mark className={"tutor-mark-highlight "+safeTone}>{children}</mark>;
    },
    u({children}){
      return <u className="tutor-mark-underline">{children}</u>;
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
        if(language==="json"||language==="jsonc"){
          if(isStreaming){
            const looksVisual=/"blocks"\s*:|"chartType"\s*:|"series"\s*:/.test(source);
            return looksVisual?<VisualizationPending label="Preparing your data visual…"/>:<CodeBlock language={language} code={source} isStreaming/>;
          }
          try{
            const parsed:unknown=JSON.parse(source);
            if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed)){
              const record=parsed as Record<string,unknown>;
              if(Array.isArray(record.blocks))return <TutorCanvas value={parsed}/>;
              const chartType=record.type;
              if((chartType==="bar"||chartType==="line"||chartType==="area"||chartType==="pie"||chartType==="flow")&&Array.isArray(record.labels)&&Array.isArray(record.series)){
                return <TutorChart spec={record as never}/>;
              }
              if((record.chartType==="bar"||record.chartType==="line"||record.chartType==="area"||record.chartType==="pie")&&Array.isArray(record.labels)&&Array.isArray(record.series)){
                return <TutorChart spec={{...record,type:record.chartType} as never}/>;
              }
            }
          }catch{/* Ordinary JSON remains a copyable code block. */}
        }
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
        if(/\\begin\s*\{\s*tikzpicture\s*\}/.test(source)){
          if(isStreaming)return <VisualizationPending label="Rendering TikZ graph…"/>;
          if(supportsTikzGraph(source))return <TutorTikzGraph source={source}/>;
        }
        if(props.className?.includes("language-")||typeof props.children==="string"){
          return <CodeBlock language={language} code={source} isStreaming={isStreaming}/>;
        }
      }
      return <pre className="message-code-frame">{children}</pre>;
    }
  }),[isStreaming,sources]);

  const renderedContent=normalizeLatexDelimiters(content);
  return <ReactMarkdown
    remarkPlugins={REMARK_PLUGINS}
    rehypePlugins={REHYPE_PLUGINS}
    components={components}
  >{renderedContent}</ReactMarkdown>;
}
const TutorMarkdown=memo(TutorMarkdownView);
export default TutorMarkdown;
