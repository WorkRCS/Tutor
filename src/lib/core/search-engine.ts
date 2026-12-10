import "server-only";
import {createHash} from "node:crypto";
import {tavily} from "@tavily/core";
import {env,requireEnv} from "@/lib/config/env";
import {cached} from "@/lib/core/cache-engine";
import type {ChatSource} from "@/lib/types";
function client(){return tavily({apiKey:requireEnv(env.tavilyApiKey,"TAVILY_API_KEY")});}
export async function searchWeb(query:string){
  const key=createHash("sha256").update(query.trim().toLowerCase()).digest("hex");
  return cached("tutor:search:"+key,900,async()=>{
    const result=await client().search(query,{searchDepth:"advanced",maxResults:5,includeAnswer:false});
    return {results:result.results.map(item=>({title:item.title,url:item.url,content:item.content,score:item.score}))};
  });
}
export async function extractWebPages(urls:string[]){
  if(!urls.length)return [];
  const result=await client().extract(urls,{format:"markdown"});
  return result.results.map(item=>({url:item.url,content:item.rawContent??""}));
}
export function toSources(results:Array<{title:string;url:string;content?:string}>):ChatSource[]{
  return results.map(item=>{
    let domain="";try{domain=new URL(item.url).hostname.replace(/^www\./,"");}catch{domain=item.url;}
    return {title:item.title||domain,url:item.url,domain,snippet:(item.content??"").slice(0,220),status:"found"};
  });
}