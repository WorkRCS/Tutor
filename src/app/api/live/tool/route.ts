import {NextResponse} from "next/server";
import {crawlWebsite,extractWebPages,researchWeb,searchWeb,toSources} from "@/lib/core/search-engine";
import {logTutorError} from "@/lib/core/error-handler";

export const runtime="nodejs";
export const maxDuration=120;

type Mode="search"|"extract"|"crawl"|"research";
function findUrl(value:string){return value.split(" ").find(part=>part.startsWith("https://")||part.startsWith("http://"))?.replace(/[.,;]+$/,"")??"";}

export async function POST(request:Request){
  const diagnosticId=crypto.randomUUID().slice(0,8);
  try{
    const body=await request.json() as {query?:string;mode?:Mode;url?:string;incognito?:boolean};
    const query=String(body.query??"").trim().slice(0,1000);
    const mode:Mode=["search","extract","crawl","research"].includes(String(body.mode))?body.mode as Mode:"search";
    const target=String(body.url??findUrl(query)).trim();
    const useCache=body.incognito!==true;
    if(query.length<3&&!(mode!=="search"&&target))return NextResponse.json({error:"Provide a focused request."},{status:400});

    if(mode==="search"){
      const search=await searchWeb(query,{cache:useCache});
      return NextResponse.json({
        mode,query,
        results:search.results.map(item=>({title:item.title,url:item.url,snippet:item.content}))
      },{headers:{"Cache-Control":"no-store"}});
    }

    if(mode==="extract"){
      if(!target)return NextResponse.json({error:"A public page URL is required to read one page."},{status:400});
      const pages=await extractWebPages([target],{cache:useCache});
      const sources=toSources(pages.map(page=>({title:page.url,url:page.url,content:page.content})));
      return NextResponse.json({mode,query,pages,sources},{headers:{"Cache-Control":"no-store"}});
    }

    if(mode==="crawl"){
      if(!target)return NextResponse.json({error:"A public website URL is required for a site crawl."},{status:400});
      const result=await crawlWebsite(target,{cache:useCache});
      const sources=toSources(result.pages.map(page=>({title:page.title||page.url,url:page.url,content:page.content})));
      return NextResponse.json({mode,query,pages:result.pages,sources},{headers:{"Cache-Control":"no-store"}});
    }

    const research=await researchWeb(query,{cache:useCache});
    const sources=toSources(research.sources);
    return NextResponse.json({mode,query,report:research.content,sources},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    logTutorError(diagnosticId,"Live web operation",error);
    return NextResponse.json({error:"Tutor could not complete the requested web operation.",diagnosticId},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
