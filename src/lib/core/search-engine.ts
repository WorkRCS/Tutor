import "server-only";
import {createHash} from "node:crypto";
import {isIP} from "node:net";
import {tavily} from "@tavily/core";
import {env,requireEnv} from "@/lib/config/env";
import {cached} from "@/lib/core/cache-engine";
import type {ChatSource} from "@/lib/types";

type SearchOptions={cache?:boolean};
type TavilyResult={title?:string;url:string;content?:string;raw_content?:string;rawContent?:string;score?:number;published_date?:string};
type TavilyPage={url:string;content:string};

function client(){return tavily({apiKey:requireEnv(env.tavilyApiKey,"TAVILY_API_KEY")});}
function keyFor(kind:string,value:string){return "tutor:"+kind+":"+createHash("sha256").update(value.trim().toLowerCase()).digest("hex");}
async function withOptionalCache<T>(key:string,cache:boolean,ttl:number,load:()=>Promise<T>){return cache?cached(key,ttl,load):load();}

export async function searchWeb(query:string,options:SearchOptions={}){
  const normalized=query.trim().slice(0,500);
  if(normalized.length<3)throw new Error("Please provide a focused search query.");
  return withOptionalCache(keyFor("search",normalized),options.cache!==false,900,async()=>{
    // Basic depth is one credit per request. Result snippets are already useful context;
    // do not launch a second extraction request unless the user explicitly asks to read a URL.
    const result=await client().search(normalized,{searchDepth:"basic",maxResults:3,includeAnswer:false});
    return {results:(result.results??[]).map(item=>({
      title:item.title??"",
      url:item.url,
      content:(item.content??"").slice(0,900),
      score:item.score
    }))};
  });
}

export async function extractWebPages(urls:string[],options:SearchOptions={}):Promise<TavilyPage[]>{
  const unique=Array.from(new Set(urls.map(value=>value.trim()).filter(Boolean))).slice(0,3);
  if(!unique.length)return [];
  const cacheKey=keyFor("extract",unique.join("|"));
  return withOptionalCache(cacheKey,options.cache!==false,900,async()=>{
    const result=await client().extract(unique,{extractDepth:"basic",format:"markdown"});
    return (result.results??[]).map(item=>({url:item.url,content:(item.rawContent??"").slice(0,5000)}));
  });
}

async function tavilyPost<T>(endpoint:"crawl"|"research",body:Record<string,unknown>,timeoutMs:number):Promise<T>{
  const response=await fetch("https://api.tavily.com/"+endpoint,{
    method:"POST",
    headers:{"Authorization":"Bearer "+requireEnv(env.tavilyApiKey,"TAVILY_API_KEY"),"Content-Type":"application/json"},
    body:JSON.stringify(body),
    cache:"no-store",
    signal:AbortSignal.timeout(timeoutMs)
  });
  const data=await response.json().catch(()=>({})) as T & {detail?:{error?:string};message?:string};
  if(!response.ok)throw new Error(data.detail?.error??data.message??"The requested web task could not be completed.");
  return data;
}

function isPrivateHost(hostname:string):boolean{
  const host=hostname.toLowerCase().replace(/^\\[|\\]$/g,"");
  if(host==="localhost"||host.endsWith(".localhost")||host.endsWith(".local")||host.endsWith(".internal"))return true;
  const version=isIP(host);
  if(version===4){
    const octets=host.split(".").map(Number);
    const [a,b]=octets;
    return a===0||a===10||a===127||a>=224
      ||(a===100&&b>=64&&b<=127)
      ||(a===169&&b===254)
      ||(a===172&&b>=16&&b<=31)
      ||(a===192&&b===168)
      ||(a===198&&(b===18||b===19));
  }
  if(version===6){
    return host==="::"||host==="::1"||host.startsWith("fc")||host.startsWith("fd")
      ||/^fe[89ab]/.test(host)||host.startsWith("ff")
      ||host.startsWith("::ffff:127.")||host.startsWith("::ffff:10.")
      ||host.startsWith("::ffff:192.168.");
  }
  return false;
}

function safeWebsiteUrl(value:string){
  let url:URL;
  try{url=new URL(value.trim());}catch{throw new Error("Provide a complete website URL, including https://.");}
  if(!["http:","https:"].includes(url.protocol)||!url.hostname||url.username||url.password){
    throw new Error("Only public http or https website URLs can be processed.");
  }
  if(isPrivateHost(url.hostname))throw new Error("Private or local network addresses cannot be crawled.");
  return url.toString();
}

export async function crawlWebsite(value:string,options:SearchOptions={}){
  const url=safeWebsiteUrl(value);
  return withOptionalCache(keyFor("crawl",url),options.cache!==false,600,async()=>{
    const result=await tavilyPost<{results?:TavilyResult[]}>("crawl",{
      url,
      max_depth:1,
      max_breadth:3,
      limit:5,
      extract_depth:"basic",
      format:"markdown",
      allow_external:false,
      timeout:30
    },38_000);
    const pages=(result.results??[]).slice(0,5).map(item=>({
      url:item.url,
      title:item.title??"",
      content:(item.raw_content??item.rawContent??item.content??"").slice(0,2200)
    }));
    return {pages};
  });
}

export async function researchWeb(query:string,options:SearchOptions={}){
  const normalized=query.trim().slice(0,1000);
  if(normalized.length<6)throw new Error("Describe the research question more specifically.");
  return withOptionalCache(keyFor("research",normalized),options.cache!==false,1800,async()=>{
    const response=await fetch("https://api.tavily.com/research",{
      method:"POST",
      headers:{"Authorization":"Bearer "+requireEnv(env.tavilyApiKey,"TAVILY_API_KEY"),"Content-Type":"application/json","Accept":"text/event-stream"},
      body:JSON.stringify({
        input:normalized,
        model:"mini",
        stream:true,
        output_length:"standard",
        citation_format:"numbered"
      }),
      cache:"no-store",
      signal:AbortSignal.timeout(110_000)
    });
    if(!response.ok){
      const error=await response.json().catch(()=>({})) as {detail?:{error?:string};message?:string};
      throw new Error(error.detail?.error??error.message??"The research task could not be started.");
    }
    if(!response.body)throw new Error("The research stream was not available.");

    const reader=response.body.getReader();
    const decoder=new TextDecoder();
    let buffer="";
    let content="";
    let completed=false;
    const sourceMap=new Map<string,{title:string;url:string}>();
    const processFrame=(frame:string)=>{
      for(const line of frame.split("\\n")){
        if(line.startsWith("event:")&&line.slice(6).trim()==="done"){completed=true;continue;}
        if(!line.startsWith("data:"))continue;
        const raw=line.slice(5).trim();
        if(!raw)continue;
        if(raw==="[DONE]"){completed=true;continue;}
        let event: {
          object?:string;
          error?:string;
          choices?:Array<{delta?:{content?:unknown;sources?:Array<{title?:string;url?:string}>}}>;
        };
        try{event=JSON.parse(raw) as typeof event;}
        catch{continue;}
        if(event.object==="error"||event.error)throw new Error("The research stream reported an error.");
        const delta=event.choices?.[0]?.delta;
        if(typeof delta?.content==="string")content+=delta.content;
        else if(delta?.content&&typeof delta.content==="object")content+=JSON.stringify(delta.content);
        for(const source of delta?.sources??[]){
          if(source.url)sourceMap.set(source.url,{title:source.title??"",url:source.url});
        }
      }
    };

    try{
      while(true){
        const part=await reader.read();
        if(part.done)break;
        buffer+=decoder.decode(part.value,{stream:true});
        const frames=buffer.split(/\\r?\\n\\r?\\n/);
        buffer=frames.pop()??"";
        for(const frame of frames)processFrame(frame);
      }
      buffer+=decoder.decode();
      if(buffer.trim())processFrame(buffer);
    }finally{
      try{reader.releaseLock();}catch{}
    }
    if(!completed||!content.trim()){
      throw new Error("The research task did not return a complete report.");
    }
    return {
      content:content.slice(0,14_000),
      sources:Array.from(sourceMap.values()).slice(0,12)
    };
  });
}
export function toSources(results:Array<{title?:string;url:string;content?:string}>):ChatSource[]{
  return results.map(item=>{
    let domain="";
    try{domain=new URL(item.url).hostname.replace(/^www\./,"");}catch{domain=item.url;}
    return {title:item.title||domain,url:item.url,domain,snippet:(item.content??"").slice(0,220),status:"read"};
  });
}
