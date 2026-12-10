"use client";

import {Children,isValidElement} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/contrib/mhchem";
import TutorChart from "@/components/tutor-chart";
import TutorDiagram from "@/components/tutor-diagram";

export default function TutorMarkdown({content,isStreaming=false}:{content:string;isStreaming?:boolean}){
  return <ReactMarkdown
    remarkPlugins={[remarkGfm,remarkMath]}
    rehypePlugins={[rehypeKatex]}
    components={{
      code({className,children}){
        const language=/language-([a-zA-Z0-9_-]+)/.exec(className??"")?.[1];
        const source=String(children).trim();
        if(language==="chart"){
          try{return <TutorChart spec={JSON.parse(source)}/>;}
          catch{return <pre className="message-code-error">This chart data could not be rendered.</pre>;}
        }
        if(language==="mermaid")return <TutorDiagram source={source} defer={isStreaming}/>;
        return <code className={className}>{children}</code>;
      },
      pre({children}){
        const child=Children.toArray(children)[0];
        if(isValidElement(child)&&(child.type===TutorChart||child.type===TutorDiagram))return <>{children}</>;
        return <pre className="message-code-frame">{children}</pre>;
      }
    }}
  >{content}</ReactMarkdown>;
}
