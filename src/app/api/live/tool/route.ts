import {NextResponse} from "next/server";
import {searchWeb,extractWebPages,toSources} from "@/lib/core/search-engine";

export const runtime="nodejs";

export async function POST(request:Request){
  try{
    const body=await request.json() as {query?:string};
    const query=String(body.query??"").trim();
    if(query.length<3||query.length>500)return NextResponse.json({error:"Provide a focused web search query."},{status:400});
    const search=await searchWeb(query);
    const sources=toSources(search.results);
    let pages:Array<{url:string;content:string}>=[];
    if(search.results.length){
      try{pages=await extractWebPages(search.results.slice(0,3).map(item=>item.url));}catch{}
    }
    return NextResponse.json({
      query,
      results:search.results.map(item=>({title:item.title,url:item.url,snippet:item.content})),
      pages,
      sources,
    });
  }catch{
    return NextResponse.json({error:"Live web search is currently unavailable."},{status:503});
  }
}
