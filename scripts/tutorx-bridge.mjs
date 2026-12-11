import {createServer, request as httpRequest} from "node:http";
import {connect as netConnect} from "node:net";
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdtemp,mkdir,readFile,writeFile,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
const HOST="127.0.0.1",PORT=43178,PREVIEW_PORT=43180,MAX_BODY=7*1024*1024,MAX_FILE=240*1024,MAX_TOTAL=5*1024*1024,MAX_FILES=1500;
const OMIT_DIRS=new Set([".git","node_modules",".next","dist","build","out","coverage",".turbo",".vercel",".cache","vendor","venv",".venv","__pycache__"]);
const OMIT_FILES=[/(^|\/)\.env(?:$|\.)/i,/\.pem$/i,/\.key$/i,/id_rsa/i,/id_ed25519/i,/(^|\/)\.npmrc$/i,/(?:secret|credentials|service[-_]?account|private[-_]?key)/i,/\.(?:p12|pfx|keystore|jks|sqlite|db)$/i];
const allowedOrigins=new Set(["http://localhost:3000","http://127.0.0.1:3000",...(process.env.TUTORX_ALLOWED_ORIGIN??"").split(",").map(v=>v.trim()).filter(Boolean)]);
const sessions=new Map();
function safePath(value){const file=String(value??"").trim().replaceAll("\\","/").replace(/^\/+/,"");if(!file||file.length>500||file.split("/").some(p=>!p||p==="."||p===".."||p.includes("\0")))return null;if(file.split("/").some(p=>OMIT_DIRS.has(p))||OMIT_FILES.some(re=>re.test(file)))return null;return file;}
function cors(req,res){const origin=req.headers.origin;if(!origin||!allowedOrigins.has(origin)){res.writeHead(403,{"Content-Type":"application/json"});res.end(JSON.stringify({error:"Tutor origin not allowed. Set TUTORX_ALLOWED_ORIGIN to the exact Tutor URL and restart the runner."}));return false;}res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");res.setHeader("Access-Control-Max-Age","600");if(req.headers["access-control-request-private-network"]==="true")res.setHeader("Access-Control-Allow-Private-Network","true");return true;}
function send(res,status,data){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify(data));}
async function bodyJson(req){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY)throw new Error("Request too large. Workspace snapshot limit is 7 MB.");chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString("utf8")||"{}");}
function getSession(id){const s=sessions.get(String(id??""));if(!s)throw new Error("Local test workspace not found. Sync the selected folder again.");return s;}
function addLog(s,kind,value){for(const line of String(value??"").split(/\r?\n/).filter(Boolean))s.logs.push({at:new Date().toISOString(),kind,text:line.slice(0,1200)});if(s.logs.length>250)s.logs.splice(0,s.logs.length-250);}
function runChild(child,timeout=180000){return new Promise(resolve=>{let output="",timedOut=false,settled=false;const append=v=>{output+=v.toString();if(output.length>300000)output=output.slice(-300000);};child.stdout?.on("data",append);child.stderr?.on("data",append);const timer=setTimeout(()=>{timedOut=true;child.kill("SIGTERM");},timeout);const finish=(code,signal)=>{if(settled)return;settled=true;clearTimeout(timer);resolve({exitCode:typeof code==="number"?code:1,signal:signal??null,timedOut,output:output.slice(-300000)});};child.on("error",e=>{append("\n"+e.message);finish(1,null);});child.on("close",finish);});}
async function createWorkspace(files,requestedProjectRoot=""){
 if(!Array.isArray(files)||files.length>MAX_FILES)throw new Error("Too many workspace files.");
 const root=await mkdtemp(path.join(tmpdir(),"tutorx-"));
 let total=0,count=0;
 const written=new Set();
 try{
  for(const row of files){
   if(!row||typeof row.path!=="string"||typeof row.content!=="string")continue;
   const rel=safePath(row.path);if(!rel)continue;
   const bytes=Buffer.byteLength(row.content,"utf8");
   if(bytes>MAX_FILE||total+bytes>MAX_TOTAL)continue;
   const dest=path.resolve(root,rel);
   if(!dest.startsWith(root+path.sep))throw new Error("Unsafe path rejected.");
   await mkdir(path.dirname(dest),{recursive:true});
   await writeFile(dest,row.content,"utf8");
   total+=bytes;count++;written.add(rel);
  }
  const packageFiles=[...written].filter(file=>file.split("/").at(-1)?.toLowerCase()==="package.json");
  packageFiles.sort((a,b)=>{
   const depth=a.split("/").length-b.split("/").length;
   return depth||a.localeCompare(b);
  });
  const htmlEntries=[...written].filter(file=>file.split("/").at(-1)?.toLowerCase()==="index.html").sort((a,b)=>a.split("/").length-b.split("/").length||a.localeCompare(b));
  const requested=String(requestedProjectRoot??"").replaceAll("\\","/").replace(/^\/+|\/+$/g,"");
  const requestedManifest=requested?requested+"/package.json":"package.json";
  const manifestPath=written.has(requestedManifest)?requestedManifest:(packageFiles[0]??"");
  const htmlEntry=htmlEntries[0]??"";
  const projectRoot=manifestPath?(path.posix.dirname(manifestPath)==="."?"":path.posix.dirname(manifestPath)):(htmlEntry&&path.posix.dirname(htmlEntry)!=="."?path.posix.dirname(htmlEntry):"");
  let manifest=null,manifestError="";
  if(manifestPath){
   try{
    manifest=JSON.parse(await readFile(path.join(root,manifestPath),"utf8"));
    if(!manifest||typeof manifest!=="object"||Array.isArray(manifest))throw new Error("package.json must contain a JSON object.");
   }catch(error){
    manifestError=error instanceof Error?error.message:"The project package.json could not be read.";
    manifest=null;
   }
  }
  const declaredManager=String(manifest?.packageManager??"").split("@")[0].toLowerCase();
  const packageManager=["npm","pnpm","yarn","bun"].includes(declaredManager)
   ?declaredManager
   :written.has("bun.lock")||written.has("bun.lockb")?"bun"
   :written.has("pnpm-lock.yaml")?"pnpm"
   :written.has("yarn.lock")?"yarn"
   :"npm";
  // In a monorepo keep installRoot at the workspace root, but preview the
  // first actual app package that declares a dev script when root has none.
  let devManifestPath=manifestPath,devManifest=manifest;
  if(typeof manifest?.scripts?.dev!=="string"){
   const devCandidates=[];
   for(const candidate of packageFiles){
    if(candidate===manifestPath)continue;
    try{
     const candidateManifest=JSON.parse(await readFile(path.join(root,candidate),"utf8"));
     if(typeof candidateManifest?.scripts?.dev==="string"){
      const normalized=candidate.toLowerCase();
      const rank=/^(?:apps\/)?(?:web|frontend|client)\//.test(normalized)?0
       :/(?:^|\/)(?:web|frontend|client)\//.test(normalized)?1
       :/(?:^|\/)(?:app|site|dashboard)\//.test(normalized)?2:3;
      devCandidates.push({path:candidate,manifest:candidateManifest,rank,depth:candidate.split("/").length});
     }
    }catch{}
   }
   devCandidates.sort((a,b)=>a.rank-b.rank||a.depth-b.depth||a.path.localeCompare(b.path));
   if(devCandidates.length){devManifestPath=devCandidates[0].path;devManifest=devCandidates[0].manifest;}
  }
  const devProjectRoot=devManifestPath?(path.posix.dirname(devManifestPath)==="."?"":path.posix.dirname(devManifestPath)):projectRoot;
  const session={id:randomUUID(),root,files:count,total,projectRoot,manifestPath,manifest,manifestError,entryHtml:htmlEntry,packageManager,devProjectRoot,devManifest,devManifestPath,devProcess:null,staticServer:null,devPort:null,previewStarted:false,logs:[]};
  sessions.set(session.id,session);
  return session;
 }catch(error){
  await rm(root,{recursive:true,force:true});
  throw error;
 }
}

async function freePort(start){for(let p=start;p<start+30;p++){const ok=await new Promise(resolve=>{const server=createServer();server.once("error",()=>resolve(false));server.listen(p,HOST,()=>server.close(()=>resolve(true)));});if(ok)return p;}throw new Error("No free preview port available.");}
const STATIC_MIME={
 ".html":"text/html; charset=utf-8",".htm":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",
 ".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".json":"application/json; charset=utf-8",
 ".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".gif":"image/gif",".webp":"image/webp",".ico":"image/x-icon",
 ".pdf":"application/pdf",".txt":"text/plain; charset=utf-8",".xml":"application/xml; charset=utf-8",
 ".woff":"font/woff",".woff2":"font/woff2",".ttf":"font/ttf",".otf":"font/otf",
 ".mp3":"audio/mpeg",".wav":"audio/wav",".m4a":"audio/mp4",".mp4":"video/mp4",".webm":"video/webm",".wasm":"application/wasm"
};
async function createStaticPreview(session){
 const root=path.resolve(session.root,session.projectRoot||"");
 const indexFile=path.join(session.root,session.entryHtml||"index.html");
 try{const info=await stat(indexFile);if(!info.isFile())throw new Error("not a file");}
 catch{throw new Error("No package.json or index.html was found. Select a web app folder with a package.json or static index.html entry point.");}
 const port=await freePort(43181);
 const server=createServer(async(req,res)=>{
  if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405,{"Allow":"GET, HEAD"});res.end();return;}
  try{
   let pathname;
   try{pathname=decodeURIComponent(new URL(req.url??"/","http://localhost").pathname);}
   catch{res.writeHead(400);res.end("Invalid URL path.");return;}
   const relative=pathname.replace(/^\/+|\/+$/g,"")||"index.html";
   const safe=safePath(relative);
   if(!safe){res.writeHead(403);res.end("Path is not available.");return;}
   let target=path.resolve(root,safe);
   if(target!==root&&!target.startsWith(root+path.sep)){res.writeHead(403);res.end("Path is not available.");return;}
   let info;
   try{info=await stat(target);}
   catch{
    if(!path.extname(relative)){target=indexFile;info=await stat(target);}
    else{res.writeHead(404);res.end("File not found.");return;}
   }
   if(info.isDirectory()){target=path.join(target,"index.html");info=await stat(target);}
   if(!info.isFile()){res.writeHead(404);res.end("File not found.");return;}
   const bytes=await readFile(target);
   const type=STATIC_MIME[path.extname(target).toLowerCase()]??"application/octet-stream";
   res.writeHead(200,{"Content-Type":type,"Content-Length":String(bytes.length),"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
   if(req.method==="HEAD")res.end();else res.end(bytes);
  }catch(error){
   if(!res.headersSent)res.writeHead(500,{"Content-Type":"text/plain; charset=utf-8"});
   res.end(error instanceof Error?error.message:"Static preview failed.");
  }
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,HOST,resolve);});
 return {server,port};
}
const clientFunction=function(allowed){const parentOrigin=(()=>{try{return new URL(document.referrer).origin}catch{return ""}})();if(!allowed.includes(parentOrigin)||window.parent===window)return;const emit=(type,detail)=>window.parent.postMessage({source:"tutorx-local-preview",type,detail,at:new Date().toISOString()},"*");const safe=v=>String(v??"").slice(0,600);const valueFor=el=>{const type=(el.type||"").toLowerCase();const hint=[el.name,el.id,el.placeholder,el.getAttribute("aria-label"),el.labels?.[0]?.innerText].join(" ").toLowerCase();if(["password","file","hidden","submit","button","reset"].includes(type))return null;if(type==="email"||/email|e-mail/.test(hint))return "tutorx.test@example.com";if(type==="tel"||/phone|mobile|tel/.test(hint))return "+15555550123";if(type==="url"||/website|url/.test(hint))return "https://example.com";if(type==="number"||/age|amount|price|count|quantity/.test(hint))return el.min||"2";if(type==="date")return new Date().toISOString().slice(0,10);if(type==="time")return "10:30";if(/first.?name|given.?name/.test(hint))return "Alex";if(/last.?name|family.?name|surname/.test(hint))return "Morgan";if(/name/.test(hint))return "Alex Morgan";if(/address/.test(hint))return "123 Example Street";if(/city/.test(hint))return "Sample City";if(/zip|postal/.test(hint))return "10001";if(/message|comment|description|bio/.test(hint))return "Automated Tutor X preview test.";return "Tutor X test";};const fill=()=>{let filled=0,skipped=0;const fields=[...document.querySelectorAll("input,textarea,select")].filter(el=>!el.disabled&&!el.readOnly&&el.getAttribute("aria-hidden")!=="true");const groups=new Set();for(const el of fields){const type=(el.type||"").toLowerCase();if(type==="radio"){if(groups.has(el.name))continue;groups.add(el.name);const choice=fields.find(v=>v.type==="radio"&&v.name===el.name&&!v.disabled);if(choice){choice.checked=true;choice.dispatchEvent(new Event("input",{bubbles:true}));choice.dispatchEvent(new Event("change",{bubbles:true}));filled++;}continue;}if(type==="checkbox"){el.checked=true;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));filled++;continue;}if(el.tagName==="SELECT"){const choice=[...el.options].find(v=>!v.disabled&&v.value!=="");if(choice){el.value=choice.value;el.dispatchEvent(new Event("change",{bubbles:true}));filled++;}else skipped++;continue;}if(el.value){skipped++;continue;}const value=valueFor(el);if(value===null){skipped++;continue;}el.focus();const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value")?.set;if(setter)setter.call(el,value);else el.value=value;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));el.dispatchEvent(new Event("blur",{bubbles:true}));filled++;}emit("autofill-result",{filled,skipped,total:fields.length,message:"Synthetic test values filled. Password and file fields were skipped; forms were not submitted."});};window.addEventListener("message",event=>{if(event.source!==window.parent||event.origin!==parentOrigin||!event.data||event.data.source!=="tutorx-parent")return;if(event.data.type==="autofill")fill();if(event.data.type==="ping")emit("preview-ready",{title:document.title,url:location.href});});window.addEventListener("error",event=>emit("browser-error",{message:safe(event.message),file:safe(event.filename),line:event.lineno||0}));window.addEventListener("unhandledrejection",event=>emit("browser-error",{message:safe(event.reason?.message||event.reason)}));const oldError=console.error.bind(console);console.error=(...args)=>{emit("console-error",{message:safe(args.map(v=>typeof v==="string"?v:v?.message||JSON.stringify(v)).join(" "))});oldError(...args);};const oldFetch=window.fetch.bind(window);window.fetch=(...args)=>oldFetch(...args).then(response=>{if(!response.ok)emit("http-error",{status:response.status,url:safe(response.url)});return response;}).catch(error=>{emit("browser-error",{message:safe(error.message)});throw error;});document.addEventListener("submit",event=>emit("form-submit",{form:safe(event.target?.getAttribute("name")||event.target?.id||"form"),action:safe(event.target?.action||location.href)}),true);emit("preview-ready",{title:document.title,url:location.href});};
const clientScript="("+clientFunction.toString()+")("+JSON.stringify([...allowedOrigins])+");";
const previewProxy=createServer((incoming,outgoing)=>{const s=[...sessions.values()].find(v=>v.previewStarted);if(incoming.url==="/__tutorx_client.js"){outgoing.writeHead(200,{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store"});outgoing.end(clientScript);return;}if(!s?.devPort){outgoing.writeHead(503,{"Content-Type":"text/plain"});outgoing.end("Start the Tutor X preview first.");return;}const headers={...incoming.headers,host:HOST+":"+s.devPort};delete headers["accept-encoding"];const upstream=httpRequest({hostname:HOST,port:s.devPort,path:incoming.url,method:incoming.method,headers},response=>{const chunks=[];response.on("data",v=>chunks.push(v));response.on("end",()=>{let data=Buffer.concat(chunks);const h={...response.headers};delete h["content-length"];delete h["content-encoding"];if(String(response.headers["content-type"]??"").includes("text/html")){data=Buffer.from(data.toString("utf8").replace(/<\/body>/i,'<script src="/__tutorx_client.js"></script></body>'));h["content-length"]=String(data.length);}outgoing.writeHead(response.statusCode??502,h);outgoing.end(data);});});upstream.on("error",error=>{if(!outgoing.headersSent)outgoing.writeHead(502);outgoing.end("Preview proxy error: "+error.message);});incoming.pipe(upstream);});
previewProxy.on("upgrade",(incoming,socket,head)=>{const s=[...sessions.values()].find(v=>v.previewStarted&&v.devPort);if(!s){socket.destroy();return;}const upstream=netConnect(s.devPort,HOST,()=>{const lines=[incoming.method+" "+incoming.url+" HTTP/"+incoming.httpVersion];for(let i=0;i<incoming.rawHeaders.length;i+=2){const n=incoming.rawHeaders[i],v=incoming.rawHeaders[i+1];lines.push((n.toLowerCase()==="host"?"Host":n)+": "+(n.toLowerCase()==="host"?HOST+":"+s.devPort:v));}upstream.write(lines.join("\r\n")+"\r\n\r\n");if(head.length)upstream.write(head);socket.pipe(upstream).pipe(socket);});upstream.on("error",()=>socket.destroy());socket.on("error",()=>upstream.destroy());});
previewProxy.listen(PREVIEW_PORT,HOST);
const server=createServer(async(req,res)=>{if(req.method==="OPTIONS"){if(!cors(req,res))return;res.writeHead(204);res.end();return;}if(!cors(req,res))return;try{
if(req.method==="GET"&&req.url==="/health"){send(res,200,{ok:true,service:"Tutor X local runner",version:1,host:HOST,port:PORT,previewPort:PREVIEW_PORT,platform:process.platform});return;}
if(req.method==="POST"&&req.url==="/workspace"){
 const data=await bodyJson(req),previousId=String(data.previousSessionId??"");
 if(previousId&&sessions.has(previousId)){const previous=sessions.get(previousId);previous.devProcess?.kill("SIGTERM");previous.staticServer?.close();sessions.delete(previousId);await rm(previous.root,{recursive:true,force:true});}
 const s=await createWorkspace(data.files,data.projectRoot);
 send(res,200,{ok:true,sessionId:s.id,fileCount:s.files,totalBytes:s.total,rootLabel:String(data.rootLabel??"Selected folder").slice(0,100),projectRoot:s.projectRoot,devProjectRoot:s.devProjectRoot,hasPackageJson:!!s.manifest,manifestError:s.manifestError,scripts:s.manifest?.scripts??{},packageManager:s.packageManager});
 return;
}

if(req.method==="POST"&&req.url==="/install"){
 const data=await bodyJson(req),s=getSession(data.sessionId);
 if(!s.manifest){send(res,200,{ok:true,skipped:true,exitCode:0,output:s.manifestError||"No package.json was found in this workspace. Package installation was skipped; choose the project folder that contains package.json to run npm checks."});return;}
 const cwd=path.join(s.root,s.projectRoot);
 try{await stat(path.join(cwd,"package.json"));}catch{send(res,200,{ok:false,exitCode:1,output:"Project manifest is missing from the synced workspace ("+(s.projectRoot?s.projectRoot+"/":"")+"package.json). Re-select the folder and sync it again; no npm command was started."});return;}
 const allowLifecycleScripts=data.permissionMode==="full";
 const manager=s.packageManager;
 const locked=manager==="npm"?await stat(path.join(cwd,"package-lock.json")).then(()=>true).catch(()=>false)
  :manager==="pnpm"?await stat(path.join(cwd,"pnpm-lock.yaml")).then(()=>true).catch(()=>false)
  :manager==="yarn"?await stat(path.join(cwd,"yarn.lock")).then(()=>true).catch(()=>false)
  :await stat(path.join(cwd,"bun.lock")).then(()=>true).catch(()=>stat(path.join(cwd,"bun.lockb")).then(()=>true).catch(()=>false));
 const scriptFlag=allowLifecycleScripts?[]:["--ignore-scripts"];
 let args;
 if(manager==="npm")args=locked?["ci",...scriptFlag,"--no-audit","--no-fund"]:["install",...scriptFlag,"--no-audit","--no-fund"];
 else if(manager==="pnpm")args=["install",...(locked?["--frozen-lockfile"]:[]),...scriptFlag];
 else if(manager==="yarn")args=["install","--non-interactive",...(locked?["--frozen-lockfile"]:[]),...scriptFlag];
 else args=["install",...(locked?["--frozen-lockfile"]:[]),...scriptFlag];
 const command=process.platform==="win32"&&manager!=="bun"?manager+".cmd":manager;
 addLog(s,"system",command+" "+args.join(" ")+" · "+(allowLifecycleScripts?"Full project permission (isolated copy)":"Restricted dependency install (lifecycle scripts disabled)"));
 const result=await runChild(spawn(command,args,{cwd,windowsHide:true,shell:process.platform==="win32",env:{...process.env,CI:"1",FORCE_COLOR:"0"}}),240000);
 addLog(s,result.exitCode===0?"success":"error",result.output.slice(-4000));
 send(res,200,{ok:result.exitCode===0,projectRoot:s.projectRoot,lifecycleScripts:allowLifecycleScripts,...result});return;
}

if(req.method==="POST"&&req.url==="/run"){
 const data=await bodyJson(req),s=getSession(data.sessionId),script=String(data.script??"");
 if(!/^[a-zA-Z0-9:_-]{1,80}$/.test(script))throw new Error("Invalid npm script name.");
 if(!s.manifest){send(res,200,{ok:false,script,exitCode:1,output:s.manifestError||"No package.json was found. Select the project folder before running npm scripts."});return;}
 const cwd=path.join(s.root,s.projectRoot),manifest=s.manifest;
 if(typeof manifest.scripts?.[script]!=="string")throw new Error("The selected project's package.json does not define npm run "+script+".");
 await stat(path.join(cwd,"package.json"));
 addLog(s,"command","$ "+s.packageManager+" run "+script+" (project root: "+(s.projectRoot||".")+")");
 const command=process.platform==="win32"&&s.packageManager!=="bun"?s.packageManager+".cmd":s.packageManager;
 const result=await runChild(spawn(command,["run",script],{cwd,windowsHide:true,shell:process.platform==="win32",env:{...process.env,CI:"1",FORCE_COLOR:"0"}}));
 addLog(s,result.exitCode===0?"success":"error",result.output.slice(-8000));
 send(res,200,{ok:result.exitCode===0,script,projectRoot:s.projectRoot,...result});return;
}

if(req.method==="POST"&&req.url==="/preview/start"){
 const data=await bodyJson(req),s=getSession(data.sessionId);
 if(s.previewStarted&&s.devPort){send(res,200,{ok:true,url:"http://"+HOST+":"+PREVIEW_PORT,port:s.devPort,alreadyRunning:true,projectRoot:s.projectRoot,static:!!s.staticServer});return;}
 if(!s.manifest){
  try{
   const preview=await createStaticPreview(s);
   s.staticServer=preview.server;s.devPort=preview.port;s.previewStarted=true;
   addLog(s,"success","Static HTML preview started from "+(s.projectRoot||".")+"/index.html");
   send(res,200,{ok:true,url:"http://"+HOST+":"+PREVIEW_PORT,port:s.devPort,projectRoot:s.projectRoot,static:true});
  }catch(error){send(res,200,{ok:false,error:error instanceof Error?error.message:"Static preview could not be started."});}
  return;
 }
 const cwd=path.join(s.root,s.devProjectRoot||s.projectRoot),manifest=s.devManifest??s.manifest;
 if(typeof manifest.scripts?.dev!=="string"){send(res,200,{ok:false,error:"The selected project does not define a dev script in package.json."});return;}
 const port=await freePort(43181),vite=/\bvite\b/i.test(manifest.scripts.dev),args=["run","dev",...(s.packageManager==="yarn"?[]:["--"]),...(vite?["--host",HOST,"--port",String(port)]:["--hostname",HOST,"--port",String(port)])],command=process.platform==="win32"&&s.packageManager!=="bun"?s.packageManager+".cmd":s.packageManager;
 const child=spawn(command,args,{cwd,windowsHide:true,shell:process.platform==="win32",env:{...process.env,CI:"1",FORCE_COLOR:"0",HOST,PORT:String(port)}});
 s.devProcess=child;s.devPort=port;s.previewStarted=true;
 child.stdout.on("data",v=>addLog(s,"preview",v.toString()));child.stderr.on("data",v=>addLog(s,"preview",v.toString()));
 child.on("close",code=>{addLog(s,"system","Preview exited with code "+code);s.previewStarted=false;s.devProcess=null;});
 let ready=false;for(let i=0;i<45;i++){if(child.exitCode!==null)break;try{const r=await fetch("http://"+HOST+":"+port,{signal:AbortSignal.timeout(800)});if(r.status<500){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,500));}
 if(!ready){addLog(s,"error","Preview did not become ready. Check dependencies and scripts.");send(res,200,{ok:false,error:"Preview did not become ready within 22 seconds. See Terminal logs."});return;}
 send(res,200,{ok:true,url:"http://"+HOST+":"+PREVIEW_PORT,port,projectRoot:s.projectRoot,devProjectRoot:s.devProjectRoot});return;
}

if(req.method==="GET"&&req.url?.startsWith("/logs?")){const p=new URL(req.url,"http://localhost").searchParams,s=getSession(p.get("sessionId"));send(res,200,{logs:s.logs.slice(-120)});return;}
if(req.method==="POST"&&req.url==="/session/close"){const data=await bodyJson(req),s=getSession(data.sessionId);s.devProcess?.kill("SIGTERM");s.staticServer?.close();sessions.delete(s.id);await rm(s.root,{recursive:true,force:true});send(res,200,{ok:true});return;}
send(res,404,{error:"Unknown local runner endpoint."});
}catch(error){send(res,400,{error:error instanceof Error?error.message:"Local runner failed."});}});
server.listen(PORT,HOST,()=>{console.log("Tutor X local runner listening on http://"+HOST+":"+PORT);console.log("Allowed Tutor origins: "+[...allowedOrigins].join(", "));console.log("Commands run in temporary workspace copies, not your selected folder.");});
function shutdown(){for(const s of sessions.values()){s.devProcess?.kill("SIGTERM");s.staticServer?.close();void rm(s.root,{recursive:true,force:true});}previewProxy.close();server.close(()=>process.exit(0));}
process.on("SIGINT",shutdown);process.on("SIGTERM",shutdown);
