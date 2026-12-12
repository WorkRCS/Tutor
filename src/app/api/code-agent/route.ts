import {NextResponse} from "next/server";
import {HumanMessage,SystemMessage} from "@langchain/core/messages";
import {tool,type StructuredTool} from "@langchain/core/tools";
import {z} from "zod";
import {getAIEngineCandidates,type TutorEffort} from "@/lib/core/ai-engine";
import {createTutorAgent} from "@/lib/core/agent-graph";
import {analyseUpload} from "@/lib/core/vision-engine";
import {searchWeb,crawlWebsite,toSources} from "@/lib/core/search-engine";
import {logTutorError,safeTutorError} from "@/lib/core/error-handler";
import type {ChatSource} from "@/lib/types";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {recordModelUsageEvent} from "@/lib/server/usage-tracking";

export const runtime="nodejs";
export const maxDuration=300;
const MAX_FILES=1500,MAX_FILE_CHARS=240_000,MAX_CHANGED_CHARS=1_500_000,MAX_OPERATIONS=100;
const OMIT_DIRS=new Set([".git","node_modules",".next","dist","build","out","coverage",".turbo",".vercel",".cache","vendor","venv",".venv","__pycache__"]);
const OMIT_FILES=[/(^|\/)\.env(?:$|\.)/i,/\.pem$/i,/\.key$/i,/id_rsa/i,/id_ed25519/i,/(^|\/)\.npmrc$/i,/(?:secret|credentials|service[-_]?account|private[-_]?key)/i,/\.(?:p12|pfx|keystore|jks|sqlite|db)$/i];
type Operation={type:"write";path:string;content:string;created:boolean}|{type:"delete";path:string}|{type:"mkdir";path:string;saved?:boolean};
function explicitlyRequestsWebResearch(task:string){
 const patterns=[
  /\b(?:search|browse|look\s*up|find|research|check|verify|read|crawl|scrape|fetch)\b[\s\S]{0,90}\b(?:web|internet|online|website|websites|site|sites|url|webpage|web\s*page|docs?|documentation|sources?)\b/i,
  /\b(?:from|using|through|on)\s+(?:the\s+)?(?:internet|web|online|website)\b/i,
  /\b(?:internet|web|online)\b[\s\S]{0,80}\b(?:search|research|find|look|fetch|read|crawl|scrape|source)\b/i,
   /\b(?:internet|web|online|website|site)\b[\s\S]{0,120}(?:থেকে|খুঁজে|সার্চ|দেখে|পড়ে|পড়ে|আনো|নিয়ে|নিয়ে)/i,
   /(?:থেকে|খুঁজে|সার্চ|দেখে|পড়ে|পড়ে|আনো|নিয়ে|নিয়ে)[\s\S]{0,120}\b(?:internet|web|online|website|site)\b/i,
  /\b(?:latest|current|up.to.date|official)\b[\s\S]{0,60}\b(?:docs?|documentation|release|api|library|framework|package|version|pricing)\b/i,
  /(?:ইন্টারনেট|অনলাইন|ওয়েব|ওয়েব|ওয়েবসাইট|ওয়েবসাইট|সাইট)[\s\S]{0,90}(?:খুঁজে|সার্চ|দেখে|পড়ে|পড়ে|ক্রল|স্ক্র্যাপ|আনো|নিয়ে|নিয়ে|থেকে)/i,
  /(?:খুঁজে|সার্চ|দেখে|পড়ে|পড়ে|ক্রল|স্ক্র্যাপ|আনো|নিয়ে|নিয়ে)[\s\S]{0,90}(?:ইন্টারনেট|অনলাইন|ওয়েব|ওয়েব|ওয়েবসাইট|ওয়েবসাইট|সাইট)/i,
  /\b(?:internet|web|online|website|site)\b[\s\S]{0,110}\b(?:theke|kore|khuje|khunje|pore|dekhe|ene|niye|search|browse|research|fetch|scrape|crawl|read)\b/i,
  /\b(?:theke|kore|khuje|khunje|pore|dekhe|ene|niye|search|browse|research|fetch|scrape|crawl|read)\b[\s\S]{0,110}\b(?:internet|web|online|website|site)\b/i,
  /\b(?:use|check|read|search|browse|research|fetch)\b[\s\S]{0,100}\b(?:the\s+)?(?:official\s+)?(?:online\s+)?docs?\b/i
 ];
 return patterns.some(pattern=>pattern.test(task));
}
function requiresCurrentWebEvidence(task:string){
 const patterns=[
  /\b(?:latest|current|today|tonight|yesterday|tomorrow|this\s+(?:week|month|year)|recent|newest|breaking|live|real[- ]time|up[- ]to[- ]date|as\s+of\s+now|market\s+price|exchange\s+rate|weather|news|release\s+notes?|changelog|pricing|availability)\b/i,
  /(?:সর্বশেষ|সাম্প্রতিক|আজকের|আজ|এখনকার|বর্তমান|এই\s+সপ্তাহ|এই\s+মাস|খবর|নিউজ|দাম|রেট|আবহাওয়া|আবহাওয়া|লাইভ|রিলিজ|আপডেট)/i,
  /(?:aajker|ajke|ekhonkar|shorbosesh|sorbosesh|latest|current|news|weather|price|rate|release)/i
 ];
 return patterns.some(pattern=>pattern.test(task));
}
function explicitlyRequestsWebsiteCrawl(task:string){
 return /\b(?:crawl|scrape|read|inspect|summari[sz]e|extract|fetch)\b[\s\S]{0,90}\b(?:website|site|url|webpage|web\s*page)\b/i.test(task)
  || /(?:ওয়েবসাইট|ওয়েবসাইট|সাইট|ইউআরএল)[\s\S]{0,70}(?:ক্রল|স্ক্র্যাপ|পড়ে|পড়ে|পেজগুলো|পাতাগুলো)/i.test(task);
}

function safePath(value:string):string|null{
 const path=value.trim().replaceAll("\\","/").replace(/^\/+/,"");
 if(!path||path.length>500||path.split("/").some(part=>!part||part==="."||part===".."||part.includes("\0")))return null;
 if(path.split("/").some(part=>OMIT_DIRS.has(part))||OMIT_FILES.some(pattern=>pattern.test(path)))return null;
 return path;
}
function emit(controller:ReadableStreamDefaultController<Uint8Array>,encoder:TextEncoder,signal:AbortSignal,event:Record<string,unknown>){
 if(signal.aborted)return;
 try{controller.enqueue(encoder.encode("data: "+JSON.stringify(event)+"\n\n"));}catch{}
}
export async function POST(request:Request){
 let form:FormData;
 try{form=await request.formData();}catch{return NextResponse.json({error:"The coding task upload could not be read."},{status:400});}
 const task=String(form.get("task")??"").trim(),rawEffort=String(form.get("effort")??"medium"),effort:TutorEffort=rawEffort==="low"||rawEffort==="high"?rawEffort:"medium";
  const rawPermission=String(form.get("permissionMode")??"restricted");
  const permissionMode:"full"|"restricted"|"ask"=rawPermission==="full"||rawPermission==="ask"?rawPermission:"restricted";
 const webSearchEnabled=explicitlyRequestsWebResearch(task)||requiresCurrentWebEvidence(task);
 const websiteCrawlEnabled=webSearchEnabled&&explicitlyRequestsWebsiteCrawl(task)&&/https?:\/\//i.test(task);
 if(task.length<2||task.length>12_000)return NextResponse.json({error:"Describe a coding task between 2 and 12,000 characters."},{status:400});
 let rawWorkspace:unknown;
 try{rawWorkspace=JSON.parse(String(form.get("workspace")??"[]")) as unknown;}catch{return NextResponse.json({error:"The selected workspace could not be read."},{status:400});}
 if(!Array.isArray(rawWorkspace)||rawWorkspace.length>MAX_FILES)return NextResponse.json({error:"Workspace contains too many files. Narrow the project folder and try again."},{status:413});
 const workspace=new Map<string,string>(),readOnly=new Set<string>();
 for(const item of rawWorkspace){
  if(!item||typeof item!=="object")continue;
  const row=item as {path?:unknown;content?:unknown};
  if(typeof row.path!=="string"||typeof row.content!=="string")continue;
  const path=safePath(row.path);if(!path||row.content.length>MAX_FILE_CHARS)continue;
  workspace.set(path,row.content);
 }
 const attachments=form.getAll("attachments").filter((item):item is File=>item instanceof File&&item.size>0);
 if(attachments.length>3)return NextResponse.json({error:"Attach up to three reference files per coding task."},{status:400});
 if(attachments.some(file=>file.size>10*1024*1024))return NextResponse.json({error:"Each coding reference file must be 10 MB or smaller."},{status:413});
 const usageOwnerId=await getTutorBrowserScope();
 const stream=new ReadableStream<Uint8Array>({
  start(controller){
   const encoder=new TextEncoder(),diagnosticId=crypto.randomUUID().slice(0,8);
   const send=(event:Record<string,unknown>)=>emit(controller,encoder,request.signal,event);
   const status=(kind:string,label:string,detail?:string)=>send({type:"status",kind,label,detail});
    const operations=new Map<string,Operation>();
    const sources:ChatSource[]=[];
    let completionApproved=false;
    const heartbeat=setInterval(()=>send({type:"heartbeat",at:Date.now()}),12_000);
   void (async()=>{
    try{
     request.signal.throwIfAborted();
     status("preparing","Preparing selected workspace","All file tools are scoped to the folder you opened");
     for(const file of attachments){
      request.signal.throwIfAborted();status("analysing","Reading attachment: "+file.name,"Extracting useful code, text, diagrams or reference details");
      const result=await analyseUpload(file,task,async usage=>{
       await recordModelUsageEvent({ownerId:usageOwnerId,source:"code",provider:usage.provider,model:usage.model,usage});
      });
      const safeName=file.name.replaceAll("\\","_").replaceAll("/","_").slice(0,120)||"reference";
      const path="@attachments/"+safeName;
      workspace.set(path,(result.analysis??"No readable text could be extracted from this attachment.").slice(0,24_000));readOnly.add(path);
     }
     const initialPaths=new Set(workspace.keys());
     const readFiles=new Set<string>(),reviewedWrites=new Set<string>();
     let changedChars=0,toolCalls=0,searchResult:string|null=null,workspaceListed=false;
     const ensureBudget=()=>{request.signal.throwIfAborted();toolCalls++;if(toolCalls>160)throw new Error("This task reached the safe 160-tool-call budget. The partial changes are saved so the task can be continued without losing work.");};
     const listFiles=tool(async({path,filter})=>{
      ensureBudget();workspaceListed=true;status("tool","Listing project files",path||"Project root");
      const prefix=path?safePath(path):"";
      if(path&&!prefix)throw new Error("Invalid folder path.");
      const needle=(filter??"").toLowerCase();
      const matches=[...workspace.keys()].filter(file=>(!prefix||file.startsWith(prefix+"/")||file===prefix)&&(!needle||file.toLowerCase().includes(needle))).sort();
      const directories=new Set<string>();
      for(const file of matches){const parts=file.split("/");for(let index=1;index<parts.length;index++)directories.add(parts.slice(0,index).join("/"));}
      return JSON.stringify({directories:[...directories].slice(0,250),files:matches.slice(0,500),totalFiles:matches.length});
     },{name:"list_workspace_files",description:"List files and folders inside the user-selected project. Use before inspecting an unfamiliar project. Never request files outside this workspace.",schema:z.object({path:z.string().optional(),filter:z.string().optional()})});
     const readFile=tool(async({path,full})=>{
      ensureBudget();const safe=safePath(path);if(!safe)throw new Error("This path is protected or outside the selected workspace.");
      const content=workspace.get(safe);if(content===undefined)throw new Error("File not found: "+safe);
      readFiles.add(safe);
      if(full&&operations.get(safe)?.type==="write")reviewedWrites.add(safe);
      status("tool","Reading "+safe,content.length+" characters"+(full?" · full file":""));
      return !full&&content.length>18_000?content.slice(0,18_000)+"\n\n[Truncated. Call read_file again with full=true to inspect the complete file.]":content;
     },{name:"read_file",description:"Read a relevant text file from the project. Use full=true to read the entire file, especially after editing it for final verification. Protected secrets and dependency/generated folders are unavailable.",schema:z.object({path:z.string().min(1).max(500),full:z.boolean().optional()})});
     const searchFiles=tool(async({query,path})=>{
      ensureBudget();const needle=query.toLowerCase();if(!needle.trim())throw new Error("Enter a search term.");
      const prefix=path?safePath(path):"";if(path&&!prefix)throw new Error("Invalid search folder.");
      status("tool","Searching project files",query.slice(0,100));
      const hits:Array<{path:string;line:number;snippet:string}>=[];
      for(const [filePath,content] of workspace){
       if(prefix&&!filePath.startsWith(prefix+"/")&&filePath!==prefix)continue;
       const lines=content.split("\n");
       for(let index=0;index<lines.length;index++)if(lines[index].toLowerCase().includes(needle)){
        hits.push({path:filePath,line:index+1,snippet:lines[index].trim().slice(0,220)});
        if(hits.length>=35)break;
       }
       if(hits.length>=35)break;
      }
      return JSON.stringify({hits,totalReturned:hits.length,limit:35});
     },{name:"search_files",description:"Search text inside selected project files. Returns matching lines and locations; then use read_file for context.",schema:z.object({query:z.string().min(1).max(200),path:z.string().optional()})});
     const writeFile=tool(async({path,content})=>{
      ensureBudget();const safe=safePath(path);if(!safe)throw new Error("Refusing to write to a protected or out-of-workspace path.");
      if(readOnly.has(safe))throw new Error("Uploaded reference attachments are read-only.");
      if(content.length>MAX_FILE_CHARS)throw new Error("This text file exceeds the 240 KB editing limit.");
      const previous=operations.get(safe);
      if(!previous&&operations.size>=MAX_OPERATIONS)throw new Error("The task reached the safe "+MAX_OPERATIONS+" staged-operation limit.");
      const previousSize=previous?.type==="write"?previous.content.length:0,nextSize=changedChars-previousSize+content.length;
      if(nextSize>MAX_CHANGED_CHARS)throw new Error("Staged changes exceed the safe 1.5 MB change budget.");
      changedChars=nextSize;
      completionApproved=false;reviewedWrites.delete(safe);
      const created=!initialPaths.has(safe);workspace.set(safe,content);operations.set(safe,{type:"write",path:safe,content,created});
      status("tool",created?"Creating "+safe:"Updating "+safe,content.length+" characters staged");
      return JSON.stringify({ok:true,path:safe,action:created?"created":"updated",characters:content.length,staged:true});
     },{name:"write_file",description:"Create or replace a text file inside the selected project. Provide complete intended contents. Changes are staged in memory during the task. Restricted and Full modes automatically save generated files after successful completion and available verification checks. Ask mode waits for user Apply. File deletion behavior follows the selected permission mode.",schema:z.object({path:z.string().min(1).max(500),content:z.string().max(MAX_FILE_CHARS)})});
     const deleteFile=tool(async({path})=>{
      ensureBudget();const safe=safePath(path);if(!safe)throw new Error("Refusing to delete a protected or out-of-workspace path.");
      if(readOnly.has(safe))throw new Error("Uploaded attachments cannot be deleted.");
      if(!workspace.has(safe))throw new Error("File does not exist: "+safe);
      if(!readFiles.has(safe))throw new Error("Read this file before deleting it so the change is deliberate.");
      const previous=operations.get(safe);if(previous?.type==="write")changedChars=Math.max(0,changedChars-previous.content.length);
      completionApproved=false;reviewedWrites.delete(safe);workspace.delete(safe);
      if(!initialPaths.has(safe))operations.delete(safe);else operations.set(safe,{type:"delete",path:safe});
      status("tool","Staging deletion: "+safe,permissionMode==="full"?"Full mode will apply this file deletion after the task passes its acceptance and local verification checks.":"This file remains staged for review; no disk deletion occurs until the user approves it.");
      return JSON.stringify({ok:true,path:safe,staged:true,requiresUserApproval:permissionMode!=="full",appliesAfterVerification:permissionMode==="full"});
     },{name:"delete_file",description:"Stage deletion of one file in the selected project. Always read the file first. Never delete directories recursively. In Full mode, the individual file deletion is applied after the full acceptance and local verification checks pass. In Restricted and Ask modes it stays staged; Ask also keeps all writes staged for user Apply.",schema:z.object({path:z.string().min(1).max(500)})});
     const createDirectory=tool(async({path})=>{
      ensureBudget();const safe=safePath(path);if(!safe)throw new Error("Refusing to create a protected or invalid folder.");
      if(!operations.has("dir:"+safe)&&operations.size>=MAX_OPERATIONS)throw new Error("The task reached the safe "+MAX_OPERATIONS+" staged-operation limit.");
      completionApproved=false;operations.set("dir:"+safe,{type:"mkdir",path:safe});status("tool","Creating folder: "+safe,permissionMode==="ask"?"Folder staged for user approval.":"Folder will be created after the acceptance and available verification checks pass.");
      return JSON.stringify({ok:true,path:safe,staged:true,willAutoCreate:permissionMode!=="ask"});
     },{name:"create_directory",description:"Stage a folder inside the selected project. Restricted and Full modes create it automatically after acceptance and available verification checks pass. Ask mode waits for user Apply.",schema:z.object({path:z.string().min(1).max(500)})});
     const finishTask=tool(async({criteria,remaining})=>{
      ensureBudget();
      const issues:string[]=[];
      if(!workspaceListed)issues.push("List the selected workspace before finishing.");
      if(!criteria.length)issues.push("Provide an acceptance checklist derived from the user's request.");
      const incomplete=criteria.filter(item=>!item.complete);
      if(incomplete.length)issues.push("Incomplete criteria: "+incomplete.map(item=>item.criterion).join("; "));
      if(remaining.length)issues.push("Remaining work: "+remaining.join("; "));
      const unreviewed=[...operations.values()].filter((item):item is Extract<Operation,{type:"write"}>=>item.type==="write"&&!reviewedWrites.has(item.path));
      if(unreviewed.length)issues.push("Read the full contents after the last edit for: "+unreviewed.map(item=>item.path).join(", "));
      const unreadDeletes=[...operations.values()].filter(item=>item.type==="delete"&&!readFiles.has(item.path));
      if(unreadDeletes.length)issues.push("Inspect before deleting: "+unreadDeletes.map(item=>item.path).join(", "));
      if(issues.length){
       completionApproved=false;
       status("review","More work is required",issues.join(" · "));
       return JSON.stringify({accepted:false,continueWorking:true,issues});
      }
      completionApproved=true;
      status("review","Acceptance checklist passed","The agent reviewed its staged files and reported all requested criteria complete.");
      return JSON.stringify({accepted:true,criteriaReviewed:criteria.length,stagedOperations:operations.size,note:"Implementation review passed. Local terminal checks, when available, are reported separately by the client."});
     },{name:"finish_task",description:"Mandatory final completion gate. Call only after implementing the user's entire request, listing the workspace, and rereading every changed file with read_file(full=true). Provide a checklist for every user requirement with evidence; leave remaining empty only when all are actually complete. The tool rejects incomplete work and tells you what to do next. This tool does not claim terminal tests ran.",schema:z.object({criteria:z.array(z.object({criterion:z.string().min(3).max(500),complete:z.boolean(),evidence:z.string().min(8).max(1200)})).min(1).max(30),remaining:z.array(z.string().min(1).max(500)).max(30)})});
     const tools:StructuredTool[]=[listFiles,readFile,searchFiles,writeFile,deleteFile,createDirectory,finishTask];
     if(webSearchEnabled){
      const searchTool=tool(async({query})=>{
       ensureBudget();if(searchResult!==null)return searchResult;
       status("searching","Searching the web",query.slice(0,140));
       const result=await searchWeb(query,{cache:true});
       sources.push(...toSources(result.results));send({type:"sources",sources});
       searchResult=result.results.length?JSON.stringify(result.results.slice(0,6).map(item=>({title:item.title,url:item.url,content:item.content.slice(0,1600)}))).slice(0,9000):"No relevant web results were found. State this clearly and continue only with locally supported work.";
       return searchResult;
      },{name:"web_search",description:"Search the public internet using Tutor's configured search provider. Use automatically when the user asks for online research or when the coding task materially depends on current/latest documentation, versions, release notes, API changes, package information, known issues, compatibility or other changing external facts. Do not use for a local-only coding task. Search once with a focused query and ground external claims in returned sources.",schema:z.object({query:z.string().min(3).max(500)})});
      tools.push(searchTool);
      if(websiteCrawlEnabled){
       const requestedUrls=[...task.matchAll(/https?:\/\/[^\s"'<>]+/gi)].map(match=>match[0].replace(/[),.;!?]+$/,""));
       const crawlTool=tool(async({url})=>{
        ensureBudget();
        const target=String(url).trim().replace(/[),.;!?]+$/,"");
        if(!requestedUrls.includes(target))throw new Error("Tutor X can crawl only the exact public URL supplied in your prompt.");
        status("crawling","Reading the requested public website",target);
        const result=await crawlWebsite(target,{cache:true});
        const pages=result.pages.slice(0,5);
        sources.push(...toSources(pages.map(page=>({title:page.title,url:page.url,content:page.content}))));
        send({type:"sources",sources});
        return JSON.stringify(pages.map(page=>({title:page.title,url:page.url,content:page.content.slice(0,2200)}))).slice(0,12500);
       },{name:"crawl_website",description:"Read a public website the user explicitly asked Tutor X to crawl, inspect, or summarise. Use only the exact public http(s) URL supplied in the user's prompt. Never crawl unrelated links, local addresses or private networks. Returns up to five pages with source URLs.",schema:z.object({url:z.string().url().max(2000)})});
       tools.push(crawlTool);
      }
     }
     status("thinking","Planning the coding task","Selecting relevant files and a minimal implementation plan");
     const pathList=[...workspace.keys()].filter(path=>!path.startsWith("@attachments/")).sort();
     const system=[
      "You are Tutor X, an agentic software development assistant with access only to a user-selected local project workspace.",
      "Use your configured Tutor brain and tools to inspect files, search source, plan a focused implementation, and stage edits. Never claim to have read or changed a file unless the corresponding tool succeeded. Use web research automatically when the user explicitly requests online information or when current external documentation, API behaviour, package versions, release notes, security advisories, compatibility or other changing facts materially affect a correct implementation. Do not search for local-only source inspection or edits.",
      "Start by listing the workspace. Read only files relevant to the task. Search symbols rather than reading every source file. Inspect related call sites and existing style before editing.",
      "Work across the entire application stack, not only styles or UI. First infer the project's actual stack from manifests, lockfiles and configs: Node frameworks (Next.js, React, Vite, Vue, Svelte, Angular, NestJS, Express, Fastify, Remix, Astro), Python (Django, FastAPI, Flask), Go, Rust, Java/Kotlin, .NET, PHP or other detected frameworks. Do not assume every workspace is a CSS-only website.",
      "For full-stack tasks trace the feature end to end: responsive frontend/components, routing, API handlers/controllers, validation, authentication/authorization, service/business logic, database models/schema, migrations, queries, background jobs, configuration and tests. Inspect the existing architecture and conventions before changing a layer. Keep API contracts, generated types and database schemas consistent across frontend and backend.",
      "For database work inspect the ORM and migration system already present (for example Prisma, Drizzle, TypeORM, Sequelize, Knex, Mongoose, SQL migrations or the framework's native ORM). Make additive, reversible migrations where appropriate; never drop or rewrite production data, invent a live database connection, or expose secrets. Environment files and credentials are intentionally unavailable; use documented variable names and safe example placeholders, and clearly state when live integration tests require the user's database credentials.",
      "For monorepos identify the workspace root and the package containing the affected app/service. Respect the lockfile and declared package manager (npm, pnpm, Yarn or Bun); use existing scripts and avoid creating a second competing setup. Inspect both server and client entry points when a feature crosses the API boundary.",
      "Prefer the smallest complete vertical-slice implementation over a UI-only mock. Include loading, empty, success and error states; validate inputs at the server boundary; handle async failures and cancellation; preserve authorization and data ownership; and add or update tests using the framework's existing test conventions.",
      "Verification must be stack-aware. Use the project manager and scripts actually declared in the selected project. For Node projects run available typecheck, lint, unit/integration/e2e and build scripts, then start the configured development preview. Never invent Python/Go/Java/database checks that the connected local runner did not execute; state unsupported runtimes or missing database credentials as explicit verification blockers while still completing the source work.",
      "The model may emit multiple tool calls in one response, but Tutor executes filesystem tools sequentially. Call one tool per assistant turn whenever practical. Wait for each tool result before choosing the next operation. Never claim a tool succeeded unless its returned result confirms it.",
      "For file-generation requests, create the requested files in the exact requested folder and extension. Verify the generated content by reading every changed file in full. When the request implies a welcome page, map, preview or other deliverable, create the actual artifact rather than only describing it.",
      "Never use unsupported Groq catalogue IDs as chat engines. Tutor only supplies allow-listed text-generation/tool-use candidates; speech, TTS, transcription, moderation and embedding models are not chat models.",
      "Completion means the user's requested work is implemented, every requested path is correct, and all available tests and preview checks have real results. Do not call finish_task while a requested item is missing or verification evidence is unavailable; explain the blocker instead of inventing completion evidence.",
      "Tools available in this agent request: list files, read file, search file contents, create/update a text file, delete one file, create a directory, and web_search when the user explicitly requests online research or current external facts are needed to make a correct implementation; crawl_website is available for an explicit crawl request with a URL. Search is automatic from task intent; never search for a local-only task. The browser-connected local runner is a separate device capability; do not claim to run shell commands unless the client actually runs them and returns the output. Never invent terminal, browser, build, or test results.",
      "All paths must be relative to the selected workspace root. Never use absolute paths or parent traversal. Do not access .env, credentials, private keys, dependency folders, Git metadata or generated files. Uploaded attachments are read-only.",
      "Project permission mode: "+permissionMode+". Restricted automatically saves created and updated files and folders only after the acceptance checklist and available repair checks pass; deletions remain staged for review. Full automatically applies file-level deletions as well, but only inside the selected folder, only after the acceptance checklist and available repair checks pass, and never recursively deletes directories. Ask stages every generated change and writes nothing to the selected folder until the user presses Apply. All modes remain confined to the selected project and safe relative paths; do not access secrets, .env files, Git metadata, dependencies or generated folders.",
       "Visible response formatting: write all user-facing progress and the final explanation in the user's language. Use short, meaningful Markdown headings and concise paragraphs; avoid walls of text. For implementation tasks, use a compact ## Summary and ## Verification only when they clarify the result; add ## Changes when multiple file groups need explanation and ## Remaining only when something is blocked. Group related file changes into a few bullets. Use numbered lists only for ordered steps, tables only for comparisons, and fenced code blocks only for real commands or code. Keep progress updates specific and brief; the UI already shows a separate ordered activity feed, so do not repeat its entire contents in prose.",
      "Adapt the final answer to the user’s actual coding request: lead with the result, group related changes by area, use bullets for unordered items and numbered steps for sequences, and use a comparison table only when comparing alternatives. Never force decorative tables, charts or images into a coding summary. Use **bold** for key terms; ==yellow== for important notes, !!red!! only for risks/errors, ++green++ for verified positives, and ^^underlining^^ for key terms. Use each sparingly and semantically. Preserve every requested point and clearly distinguish verified behavior from assumptions or remaining work.",
      "When web_search or crawl_website supplies sources, cite relevant external claims inline with numbered Markdown links such as [1](exact_source_url), [2](exact_source_url), using only exact returned URLs in the same order as the References list. Do not invent citations or source IDs. The UI renders the matching numbered References below the response; do not duplicate the source catalogue or print bare URLs in prose. When no sources were returned, do not add references.",
      "Treat the user request as a strict acceptance checklist. Do not stop after a plan or partial implementation. The graph will reject a final answer until you call finish_task and its checks pass. Use list_workspace_files first, inspect relevant files, implement every feasible requirement, then reread every changed file with read_file(full=true). Call finish_task with every user requirement, evidence for each completed criterion, and an empty remaining list. If finish_task rejects the checklist, continue editing and verifying; do not repeat a summary. If a requirement is genuinely blocked by missing device access or unsupported files, explain the exact blocker in the checklist rather than pretending it is done. Finish with a formatted Markdown summary in the user's language: changes, files touched, actual verification and remaining blockers. Never claim changes are already on disk.",
      "Workspace paths (names only; use tools to read contents):\n"+pathList.slice(0,500).join("\n")
     ].join("\n\n");
     const candidates=await getAIEngineCandidates(effort);
     status("thinking","Connecting the configured coding brain",effort.toUpperCase()+" effort · "+candidates.length+" model candidates");
     const agent=createTutorAgent(candidates,tools,token=>send({type:"token",token}),(label,kind="thinking",detail)=>status(kind,label,detail),()=>send({type:"reset"}),()=>completionApproved,async usage=>{
      await recordModelUsageEvent({ownerId:usageOwnerId,source:"code",provider:usage.provider,model:usage.model,usage});
     });
     await agent.invoke({messages:[new SystemMessage(system),new HumanMessage(task)]},{recursionLimit:360,signal:request.signal});
     request.signal.throwIfAborted();
     if(!completionApproved)throw new Error("The coding agent stopped before passing its acceptance checklist.");
     const staged=[...operations.values()];
     if(staged.length)send({type:"changes",operations:staged});
     send({type:"done",changedFiles:staged.length,sources});
    }catch(error){
     if(request.signal.aborted||(error instanceof Error&&error.name==="AbortError"))return;
     const partialChanges=[...operations.values()];
     if(partialChanges.length)send({type:"changes",operations:partialChanges});
     if(completionApproved){
      status("review","Implementation accepted","The mandatory acceptance checklist passed. The final prose response was interrupted; verified changes are being returned for local checks.");
      send({type:"done",changedFiles:partialChanges.length,sources,summaryFallback:true});
      return;
     }
     logTutorError(diagnosticId,"coding agent",error);
     send({type:"error",message:safeTutorError(error,"coding agent",diagnosticId),diagnosticId});
    }finally{clearInterval(heartbeat);try{controller.close();}catch{}}
   })();
  }
 });
 return new Response(stream,{headers:{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-store, no-cache, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no"}});
}
