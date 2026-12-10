import {NextResponse} from "next/server";
import {AIMessage,HumanMessage,SystemMessage,type BaseMessage} from "@langchain/core/messages";
import {tool} from "@langchain/core/tools";
import {z} from "zod";
import {getAIEngine} from "@/lib/core/ai-engine";
import {createTutorAgent} from "@/lib/core/agent-graph";
import {searchWeb,extractWebPages,toSources} from "@/lib/core/search-engine";
import {analyseUpload,attachmentPrompt} from "@/lib/core/vision-engine";
import {appendConversationMessage,loadConversation} from "@/lib/db/mongodb";
import type {ChatAttachment,ChatMessage,ChatSource} from "@/lib/types";
export const runtime="nodejs";
export const maxDuration=60;
function textOf(content:unknown):string{
  if(typeof content==="string")return content;
  if(Array.isArray(content))return content.map(part=>typeof part==="string"?part:part&&typeof part==="object"&&"text" in part?String((part as {text:unknown}).text):"").join("");
  return "";
}
export async function POST(request:Request){
  const form=await request.formData();
  const message=String(form.get("message")??"").trim();
  const conversationId=String(form.get("conversationId")??crypto.randomUUID());
  const files=form.getAll("files").filter((item):item is File=>item instanceof File&&item.size>0);
  if(!message&&!files.length)return NextResponse.json({error:"Write a message or attach a file."},{status:400});
  if(files.length>3)return NextResponse.json({error:"Attach up to 3 files per message."},{status:400});
  const stream=new ReadableStream<Uint8Array>({
    start(controller){
      const encoder=new TextEncoder();
      const send=(event:Record<string,unknown>)=>controller.enqueue(encoder.encode("data: "+JSON.stringify(event)+"\n\n"));
      void (async()=>{
        try{
          send({type:"status",status:"thinking",label:"Thinking"});
          const previous=await loadConversation(conversationId);
          const attachments:ChatAttachment[]=[];
          for(const file of files){
            send({type:"status",status:"analysing",label:"Analysing "+file.name});
            attachments.push(await analyseUpload(file,message));
          }
          const title=previous?.title||(message||files[0]?.name||"New chat").slice(0,72);
          const userMessage:ChatMessage={
            id:crypto.randomUUID(),role:"user",content:message,createdAt:new Date().toISOString(),
            attachments
          };
          await appendConversationMessage(conversationId,title,userMessage);
          const history=(previous?.messages??[]).slice(-12);
          const systemText=[
            "You are Tutor, a helpful, accurate and thoughtful AI assistant.",
            "Answer in the same language as the user's latest message.",
            "Use uploaded file analysis as source material. Be explicit when a file is unclear or incomplete.",
            "For current, recent, time-sensitive or niche questions, use the web_search tool before answering.",
            "When web sources are provided, cite them with Markdown links and distinguish sourced facts from your own explanation.",
            "Never claim that you searched or opened a source unless the search tool actually returned it.",
            "Do not reveal internal provider, SDK, API or infrastructure details."
          ].join("\n");
          const historyMessages:BaseMessage[]=history.map(item=>item.role==="assistant"?new AIMessage(item.content):new HumanMessage([item.content,attachmentPrompt(item.attachments??[])].filter(Boolean).join("\n\n")));
          const prompt=[message||"Please analyse the attached file(s).",attachmentPrompt(attachments)].filter(Boolean).join("\n\n");
          let sources:ChatSource[]=[];
          const searchTool=tool(async({query})=>{
            send({type:"status",status:"searching",label:"Searching the web"});
            const search=await searchWeb(query);
            const found=toSources(search.results);
            sources=[...sources.filter(source=>!found.some(item=>item.url===source.url)),...found];
            send({type:"sources",sources});
            if(!search.results.length)return "No relevant web results were found.";

            sources=sources.map(source=>found.some(item=>item.url===source.url)?{...source,status:"reading"}:source);
            send({type:"status",status:"reading",label:"Opening selected sources"});
            send({type:"sources",sources});

            let extracted:Array<{url:string;content:string}>=[];
            try{
              extracted=await extractWebPages(search.results.slice(0,3).map(item=>item.url));
            }catch{
              // Preserve usable search snippets when page extraction is blocked.
            }
            sources=sources.map(source=>found.some(item=>item.url===source.url)
              ?{...source,status:extracted.some(item=>item.url===source.url&&item.content)?"read":"found"}
              :source);
            send({type:"sources",sources});
            return JSON.stringify({
              searchResults:search.results.map(item=>({title:item.title,url:item.url,snippet:item.content})),
              openedPages:extracted
            }).slice(0,36000);
          },{
            name:"web_search",
            description:"Search the public web for current facts, niche information, verification and sources. Use concise, focused queries.",
            schema:z.object({query:z.string().min(3).describe("A focused web search query")})
          });

          const agent=createTutorAgent(getAIEngine(),[searchTool],(token)=>send({type:"token",token}));
          const result=await agent.invoke(
            {messages:[new SystemMessage(systemText),...historyMessages,new HumanMessage(prompt)]},
            {recursionLimit:8}
          );
          send({type:"status",status:"responding",label:"Preparing your answer"});
          const finalMessage=result.messages[result.messages.length-1];
          const answer=textOf(finalMessage?.content);
          if(!answer)throw new Error("The assistant did not return a final answer.");
          const assistantMessage:ChatMessage={
            id:crypto.randomUUID(),role:"assistant",content:answer,createdAt:new Date().toISOString(),sources
          };
          await appendConversationMessage(conversationId,title,assistantMessage);
          send({type:"done",conversationId,messageId:assistantMessage.id});
        }catch(error){
          send({type:"error",message:"Tutor couldn't complete that request. Check the server configuration and try again."});
        }finally{controller.close();}
      })();
    }
  });
  return new Response(stream,{headers:{
    "Content-Type":"text/event-stream; charset=utf-8",
    "Cache-Control":"no-cache, no-transform",
    "Connection":"keep-alive",
    "X-Accel-Buffering":"no"
  }});
}