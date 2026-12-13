"use client";
import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore,useTransition,type CSSProperties,type PointerEvent as ReactPointerEvent,type KeyboardEvent as ReactKeyboardEvent,type UIEvent} from "react";
import TutorMarkdown from "@/components/tutor-markdown";
import TutorWorkspaceSidebar from "@/components/tutor-workspace-sidebar";
import TutorSettingsDialog from "@/components/tutor-settings-dialog";
import hljs from "highlight.js/lib/common";
import Image from "next/image";
import {ArrowUp,BrainCircuit,Check,CheckCircle2,ChevronDown,ChevronRight,CircleAlert,Code2,Copy,Eye,ExternalLink,FlaskConical,FolderOpen,FolderPlus,Globe2,History,LoaderCircle,Menu,MessageSquare,Mic,MicOff,Paperclip,PenLine,PanelLeftOpen,Play,RefreshCw,Save,Search,ShieldCheck,SlidersHorizontal,Sparkles,TerminalSquare,Trash2,X} from "lucide-react";
import type {ChatSource} from "@/lib/types";
type SpeechRecognitionAlternativeLike={transcript:string};
type SpeechRecognitionResultLike=ArrayLike<SpeechRecognitionAlternativeLike>&{isFinal:boolean};
type SpeechRecognitionEventLike={results:ArrayLike<SpeechRecognitionResultLike>};
type SpeechRecognitionLike={
 continuous:boolean;interimResults:boolean;lang:string;
 onresult:((event:SpeechRecognitionEventLike)=>void)|null;
 onerror:((event:{error?:string})=>void)|null;
 start:()=>void;stop:()=>void;abort:()=>void;
};
type SpeechRecognitionWindow=Window&{SpeechRecognition?:new()=>SpeechRecognitionLike;webkitSpeechRecognition?:new()=>SpeechRecognitionLike};

type WorkspaceFile={path:string;content:string;size:number};
type Operation={type:"write";path:string;content:string;created:boolean;saved?:boolean}|{type:"delete";path:string}|{type:"mkdir";path:string;saved?:boolean};
type AgentMessage={id:string;role:"user"|"assistant";content:string};
type AgentStep={id:string;label:string;detail?:string;kind:string;status:"active"|"complete"|"error"};
type FileLike={kind:"file";name:string;getFile:()=>Promise<File>;createWritable:()=>Promise<{write:(value:string)=>Promise<void>;close:()=>Promise<void>}>};
type DirectoryLike={kind:"directory";name:string;entries:()=>AsyncIterable<[string,DirectoryLike|FileLike]>;getDirectoryHandle:(name:string,options?:{create?:boolean})=>Promise<DirectoryLike>;getFileHandle:(name:string,options?:{create?:boolean})=>Promise<FileLike>;removeEntry:(name:string,options?:{recursive?:boolean})=>Promise<void>;queryPermission?:(descriptor:{mode:"readwrite"})=>Promise<PermissionState>;requestPermission?:(descriptor:{mode:"readwrite"})=>Promise<PermissionState>};
type Props={onNavigate:(mode:"chat"|"code"|"edu")=>void;theme:"light"|"dark";onChangeTheme:(theme:"light"|"dark")=>void};
type LocalTestResult={script:string;ok:boolean;exitCode:number;output:string};


type TaskHistoryItem={id:string;title:string;projectRoot:string;status:string;updatedAt?:string;changeCount:number};
const TUTORX_HANDLE_DB="tutorx-project-handles";
function openProjectHandleStore():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==="undefined"){reject(new Error("IndexedDB is unavailable."));return;}
  const request=indexedDB.open(TUTORX_HANDLE_DB,1);
  request.onupgradeneeded=()=>{const database=request.result;if(!database.objectStoreNames.contains("handles"))database.createObjectStore("handles",{keyPath:"taskId"});};
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error??new Error("Could not open project history storage."));
 });
}
async function saveProjectHandle(taskId:string,handle:DirectoryLike){
 if(!taskId)return;
 let database:IDBDatabase|undefined;
 try{
  database=await openProjectHandleStore();
  await new Promise<void>((resolve,reject)=>{
   const transaction=database!.transaction("handles","readwrite");
   transaction.objectStore("handles").put({taskId,handle,folderName:handle.name,savedAt:Date.now()});
   transaction.oncomplete=()=>resolve();
   transaction.onerror=()=>reject(transaction.error??new Error("Could not save project permission."));
   transaction.onabort=()=>reject(transaction.error??new Error("Project permission save was cancelled."));
  });
 }catch{/* Task history remains usable even when this browser cannot persist directory handles. */}
 finally{database?.close();}
}
async function loadProjectHandle(taskId:string):Promise<DirectoryLike|null>{
 let database:IDBDatabase|undefined;
 try{
  database=await openProjectHandleStore();
  return await new Promise<DirectoryLike|null>((resolve,reject)=>{
   const request=database!.transaction("handles","readonly").objectStore("handles").get(taskId);
   request.onsuccess=()=>resolve((request.result?.handle as DirectoryLike|undefined)??null);
   request.onerror=()=>reject(request.error??new Error("Could not restore the selected project."));
  });
 }catch{return null;}
 finally{database?.close();}
}
async function removeProjectHandle(taskId:string){
 let database:IDBDatabase|undefined;
 try{
  database=await openProjectHandleStore();
  await new Promise<void>((resolve,reject)=>{
   const transaction=database!.transaction("handles","readwrite");
   transaction.objectStore("handles").delete(taskId);
   transaction.oncomplete=()=>resolve();
   transaction.onerror=()=>reject(transaction.error??new Error("Could not remove the project history reference."));
  });
 }catch{}
 finally{database?.close();}
}
function iconIdForPath(path:string){
 const name=path.split("/").at(-1)?.toLowerCase()??path.toLowerCase();
 const ext=name.includes(".")?name.split(".").at(-1)??"":name;
 const byName:Record<string,string>={dockerfile:"docker",makefile:"shell",".gitignore":"git",".gitattributes":"git",".gitmodules":"git","license":"text","readme":"markdown"};
 if(byName[name])return byName[name];
 const map:Record<string,string>={
  js:"js-official",mjs:"js-official",cjs:"js-official",jsx:"reactjs-official",ts:"typescript-official",mts:"typescript-official",cts:"typescript-official",tsx:"reactts-official",
  py:"python",pyi:"python",go:"go",rs:"rust",java:"java",php:"php",html:"html",htm:"html",css:"css",scss:"scss",sass:"scss",less:"css",
  json:"json",jsonc:"json",yaml:"yaml",yml:"yaml",xml:"xml",md:"markdown",mdx:"mdx",txt:"text",log:"text",rst:"markdown",
  sh:"shell",bash:"shell",zsh:"shell",ps1:"powershell",bat:"shell",cmd:"shell",sql:"sql",vue:"vue",svelte:"svelte",astro:"astro",rb:"ruby",
  cs:"csharp",fs:"csharp",fsx:"csharp",cpp:"cpp",cc:"cpp",cxx:"cpp",h:"cpp",hpp:"cpp",swift:"swift",kt:"kotlin",kts:"kotlin",toml:"toml",
  pdf:"pdf",xls:"excel",xlsx:"excel",xlsm:"excel",doc:"word",docx:"word",ppt:"powerpoint",pptx:"powerpoint",
  png:"image",jpg:"image",jpeg:"image",gif:"image",webp:"image",svg:"image",ico:"image",bmp:"image",mp3:"audio",wav:"audio",m4a:"audio",
  mp4:"video",mov:"video",webm:"video",woff:"font",woff2:"font",ttf:"font",otf:"font",zip:"zip",tar:"zip",gz:"zip",graphql:"graphql",gql:"graphql"
 };
 return map[ext]??"default-file";
}
function FileGlyph({path}:{path:string}){
 const id=iconIdForPath(path);
 return <svg aria-hidden="true" className="code-file-type-icon" viewBox="0 0 32 32"><use href={"/file-icons/vscode-icons.svg#"+id}/></svg>;
}
function FolderGlyph({open=false}:{open?:boolean}){
 return <svg aria-hidden="true" className="code-file-type-icon" viewBox="0 0 32 32"><use href={"/file-icons/vscode-icons.svg#"+(open?"default-folder-opened":"default-folder")}/></svg>;
}
// Edit mode stays on one visible native textarea so browser caret and selection hit-testing remain exact.
function EditorSurface({path,content,editing,onChange}:{path:string;content:string;editing:boolean;onChange:(value:string)=>void}){
 const inputRef=useRef<HTMLTextAreaElement|null>(null),gutterRef=useRef<HTMLDivElement|null>(null);
 const selectionRef=useRef<{start:number;end:number;direction:"forward"|"backward"|"none"}>({start:0,end:0,direction:"none"});
 const language=codeLanguage(path);
 const highlighted=useMemo(()=>{
  if(editing)return "";
  try{
   if(language!=="plaintext"&&hljs.getLanguage(language))return hljs.highlight(content,{language,ignoreIllegals:true}).value;
   return hljs.highlightAuto(content).value;
  }catch{return content.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");}
 },[content,language,editing]);
 const lines=useMemo(()=>Array.from({length:Math.max(1,content.split("\n").length)},(_,index)=>index+1),[content]);
 const syncScroll=(event:UIEvent<HTMLTextAreaElement|HTMLPreElement>)=>{
  if(gutterRef.current)gutterRef.current.scrollTop=event.currentTarget.scrollTop;
 };
 const rememberSelection=(element:HTMLTextAreaElement)=>{
  selectionRef.current={start:element.selectionStart,end:element.selectionEnd,direction:element.selectionDirection};
 };
 useEffect(()=>{
  if(!editing)return;
  const input=inputRef.current;
  if(!input)return;
  input.focus({preventScroll:true});
  const selection=selectionRef.current;
  const start=Math.min(selection.start,input.value.length),end=Math.min(selection.end,input.value.length);
  input.setSelectionRange(start,end,selection.direction);
 },[editing,path]);
 return <div className={"code-editor-surface "+(editing?"is-editing":"")}>
  <div ref={gutterRef} className="code-editor-gutter" aria-hidden="true">{lines.map(line=><span key={line}>{line}</span>)}</div>
  <div className="code-editor-codearea">
   <pre onScroll={syncScroll} className="code-editor-highlight" aria-hidden={editing}><code className="hljs" dangerouslySetInnerHTML={{__html:highlighted||" "}}/></pre>
   <textarea
    ref={inputRef}
    value={content}
    readOnly={!editing}
    tabIndex={editing?0:-1}
    aria-hidden={!editing}
    onChange={event=>onChange(event.target.value)}
    onScroll={syncScroll}
    onSelect={event=>rememberSelection(event.currentTarget)}
    onKeyUp={event=>rememberSelection(event.currentTarget)}
    onClick={event=>rememberSelection(event.currentTarget)}
    onBlur={event=>rememberSelection(event.currentTarget)}
    spellCheck={false}
    autoCapitalize="off"
    autoCorrect="off"
    autoComplete="off"
    wrap="off"
    aria-label={"Edit "+path}
    className="code-editor-input"
   />
  </div>
 </div>;
}
function WorkspaceAttachment({file,onRemove}:{file:File;onRemove:()=>void}){
 const [preview,setPreview]=useState("");
 const [textSample,setTextSample]=useState("");
 useEffect(()=>{
  const visual=file.type.startsWith("image/")||file.type==="application/pdf"||file.type.startsWith("video/")||file.type.startsWith("audio/");
  if(visual){
   const url=URL.createObjectURL(file);
   const frame=requestAnimationFrame(()=>{setPreview(url);setTextSample("");});
   return()=>{cancelAnimationFrame(frame);URL.revokeObjectURL(url);};
  }
  const clearFrame=requestAnimationFrame(()=>{setPreview("");setTextSample("");});
  if(file.type.startsWith("text/")||/\.(?:md|mdx|json|csv|xml|html|css|js|jsx|ts|tsx|py|log)$/i.test(file.name)){
   let active=true;
   void file.text().then(value=>{if(active)setTextSample(value.slice(0,180));}).catch(()=>{if(active)setTextSample("Text preview unavailable.");});
   return()=>{active=false;cancelAnimationFrame(clearFrame);};
  }
  return()=>cancelAnimationFrame(clearFrame);
 },[file]);
 const previewNode=file.type.startsWith("image/")&&preview
  ?<Image src={preview} alt={file.name} width={58} height={48} unoptimized className="code-upload-thumb"/>
  :file.type==="application/pdf"&&preview
   ?<iframe src={preview+"#toolbar=0&navpanes=0&view=FitH"} title={"PDF preview: "+file.name} className="code-upload-document-preview"/>
   :file.type.startsWith("video/")&&preview
    ?<video src={preview} className="code-upload-media-preview" muted playsInline/>
    :file.type.startsWith("audio/")&&preview
     ?<span className="code-upload-fileicon"><Mic size={20}/></span>
     :<span className="code-upload-fileicon"><FileGlyph path={file.name}/></span>;
 return <div className="code-upload-preview">
  {previewNode}
  <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-medium">{file.name}</span><span className="mt-0.5 block text-[10px] text-[var(--code-muted)]">{sizeText(file.size)} · {file.type||"Unknown file type"}</span>{textSample&&<span className="code-upload-text-sample">{textSample.replace(/\s+/g," ")}</span>}</span>
  <button type="button" onClick={onRemove} aria-label={"Remove "+file.name} className="code-small-icon"><X size={13}/></button>
 </div>;
}

type FileTreeNode={kind:"folder"|"file";name:string;path:string;children?:FileTreeNode[];file?:WorkspaceFile};
type MutableFileTreeNode={kind:"folder"|"file";name:string;path:string;children:Map<string,MutableFileTreeNode>;file?:WorkspaceFile};
function buildFileTree(files:WorkspaceFile[],folders:string[]=[]):FileTreeNode[]{
 const root=new Map<string,MutableFileTreeNode>();
 const ensureFolder=(segments:string[])=>{
  let parent=root,current:MutableFileTreeNode|undefined;
  const built:string[]=[];
  for(const name of segments){
   built.push(name);
   let node=parent.get(name);
   if(!node){node={kind:"folder",name,path:built.join("/"),children:new Map()};parent.set(name,node);}
   node.kind="folder";current=node;parent=node.children;
  }
  return current;
 };
 for(const folder of folders){const safe=safePath(folder);if(safe)ensureFolder(safe.split("/"));}
 for(const file of files){
  const parts=file.path.split("/"),leaf=parts.pop();if(!leaf)continue;
  const parent=parts.length?ensureFolder(parts):undefined;
  const target=parent?.children??root;
  target.set(leaf,{kind:"file",name:leaf,path:file.path,children:new Map(),file});
 }
 const convert=(map:Map<string,MutableFileTreeNode>):FileTreeNode[]=>{
  const items=[...map.values()];
  items.sort((a,b)=>a.kind===b.kind?a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:"base"}):a.kind==="folder"?-1:1);
  return items.map(item=>item.kind==="folder"
   ?{kind:"folder",name:item.name,path:item.path,children:convert(item.children)}
   :{kind:"file",name:item.name,path:item.path,file:item.file});
 };
 return convert(root);
}
function FileTreeRows({entries,collapsed,activePath,changedPaths,onToggle,onOpenFile}:{entries:FileTreeNode[];collapsed:Set<string>;activePath:string;changedPaths:Set<string>;onToggle:(path:string)=>void;onOpenFile:(file:WorkspaceFile)=>void}){
 return <>{entries.map(entry=>entry.kind==="folder"?<div key={entry.path} className="code-tree-folder-node">
  <button type="button" onClick={()=>onToggle(entry.path)} aria-expanded={!collapsed.has(entry.path)} className="code-tree-folder">
   <ChevronRight size={13} className={"shrink-0 transition-transform "+(collapsed.has(entry.path)?"":"rotate-90")}/><FolderGlyph open={!collapsed.has(entry.path)}/><span className="min-w-0 flex-1 truncate text-left">{entry.name}</span>
  </button>
  {!collapsed.has(entry.path)&&entry.children&&entry.children.length>0&&<div className="code-tree-children"><FileTreeRows entries={entry.children} collapsed={collapsed} activePath={activePath} changedPaths={changedPaths} onToggle={onToggle} onOpenFile={onOpenFile}/></div>}
 </div>:<button type="button" key={entry.path} onClick={()=>entry.file&&onOpenFile(entry.file)} className={"code-file-row "+(activePath===entry.path?"is-selected":"")}>
  <FileGlyph path={entry.path}/><span className="min-w-0 flex-1 truncate text-left">{entry.name}</span>{changedPaths.has(entry.path)&&<span className="code-change-dot"/>}
 </button>)}</>;
}
function codeLanguage(path:string){const ext=path.split(".").at(-1)?.toLowerCase()??"";const map:Record<string,string>={js:"javascript",jsx:"javascript",mjs:"javascript",cjs:"javascript",ts:"typescript",tsx:"typescript",html:"xml",htm:"xml",css:"css",scss:"scss",json:"json",jsonc:"json",md:"markdown",mdx:"markdown",py:"python",rb:"ruby",go:"go",rs:"rust",java:"java",kt:"kotlin",sql:"sql",sh:"bash",bash:"bash",yml:"yaml",yaml:"yaml",xml:"xml",php:"php",vue:"xml",svelte:"html",c:"c",cpp:"cpp",h:"c",hpp:"cpp",graphql:"graphql",gql:"graphql",toml:"ini",dockerfile:"dockerfile"};return map[ext]??"plaintext";}
const LOCAL_RUNNER_URL="http://127.0.0.1:43178";
async function localRunnerRequest(path:string,body?:Record<string,unknown>){const response=await fetch(LOCAL_RUNNER_URL+path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined,cache:"no-store"});const data=await response.json().catch(()=>({error:"The local runner returned an unreadable response."})) as Record<string,unknown>;if(!response.ok)throw new Error(String(data.error??"Could not reach the local runner."));return data;}
const OMIT_DIRS=new Set([".git","node_modules",".next","dist","build","out","coverage",".turbo",".vercel",".cache","vendor","venv",".venv","__pycache__"]);
const OMIT_FILES=[/(^|\/)\.env(?:$|\.)/i,/\.pem$/i,/\.key$/i,/id_rsa/i,/id_ed25519/i,/(^|\/)\.npmrc$/i,/(?:secret|credentials|service[-_]?account|private[-_]?key)/i,/\.(?:p12|pfx|keystore|jks|sqlite|db)$/i];
const TEXT_EXTS=new Set(["txt","md","mdx","json","jsonc","yaml","yml","toml","xml","html","htm","css","scss","sass","less","js","jsx","mjs","cjs","ts","tsx","mts","cts","vue","svelte","astro","php","py","pyi","rb","go","rs","java","kt","kts","scala","cs","fs","fsx","vb","cpp","cc","c","h","hpp","hh","sql","sh","bash","zsh","ps1","bat","cmd","graphql","gql","proto","swift","dart","ex","exs","erl","hs","lua","r","jl","pl","clj","elm","sol","tf","hcl","ini","cfg","conf","properties","gradle","lock","gitignore","gitattributes","editorconfig","prettierrc","eslintrc","babelrc"]);
type PermissionMode="full"|"restricted"|"ask";
const PERMISSION_MODE_EVENT="tutorx:permission-mode-change";
function getPermissionModeSnapshot():PermissionMode{
 if(typeof window==="undefined")return "restricted";
 try{const saved=localStorage.getItem("tutorx:permission-mode");return saved==="full"||saved==="ask"?saved:"restricted";}catch{return "restricted";}
}
function subscribePermissionMode(listener:()=>void){
 if(typeof window==="undefined")return ()=>{};
 window.addEventListener("storage",listener);
 window.addEventListener(PERMISSION_MODE_EVENT,listener);
 return ()=>{window.removeEventListener("storage",listener);window.removeEventListener(PERMISSION_MODE_EVENT,listener);};
}
function safePath(value:string):string|null{const path=value.trim().replaceAll("\\","/").replace(/^\/+/,"");if(!path||path.length>500||path.split("/").some(part=>!part||part==="."||part===".."||part.includes("\0")))return null;if(path.split("/").some(part=>OMIT_DIRS.has(part))||OMIT_FILES.some(re=>re.test(path)))return null;return path;}
function isText(path:string){const name=path.split("/").at(-1)??path;const ext=name.includes(".")?name.split(".").at(-1)!.toLowerCase():name.toLowerCase();return TEXT_EXTS.has(ext)||/^(dockerfile|makefile|license|readme|\.gitignore|\.gitattributes|\.editorconfig)$/i.test(name);}
function mergeOps(old:Operation[],next:Operation[]){const map=new Map(old.map(item=>[(item.type==="mkdir"?"dir:":"file:")+item.path,item]));for(const item of next)map.set((item.type==="mkdir"?"dir:":"file:")+item.path,item);return [...map.values()];}
function virtualChanges(files:WorkspaceFile[],ops:Operation[]){const map=new Map(files.map(file=>[file.path,file]));for(const op of ops){if(op.type==="delete")map.delete(op.path);if(op.type==="write")map.set(op.path,{path:op.path,content:op.content,size:new Blob([op.content]).size});}return [...map.values()].sort((a,b)=>a.path.localeCompare(b.path));}
function sizeText(size:number){return size<1024?size+" B":size<1048576?(size/1024).toFixed(1)+" KB":(size/1048576).toFixed(1)+" MB";}

export default function CodeWorkspace({onNavigate,theme,onChangeTheme}:Props){
 const root=useRef<DirectoryLike|null>(null),recorder=useRef<MediaRecorder|null>(null),media=useRef<MediaStream|null>(null),chunks=useRef<Blob[]>([]),uploadRef=useRef<HTMLInputElement>(null),taskInputRef=useRef<HTMLTextAreaElement>(null),previewFrame=useRef<HTMLIFrameElement|null>(null),speechRecognition=useRef<SpeechRecognitionLike|null>(null),dictationBase=useRef("");
 const agentFeedRef=useRef<HTMLDivElement|null>(null),agentFeedPinned=useRef(true);
 const [folder,setFolder]=useState(""),[files,setFiles]=useState<WorkspaceFile[]>([]),[activePath,setActivePath]=useState(""),[editor,setEditor]=useState(""),[ops,setOps]=useState<Operation[]>([]),[openTabs,setOpenTabs]=useState<string[]>([]),[editingFile,setEditingFile]=useState(false),[autoSave,setAutoSave]=useState(false),[dirtyPaths,setDirtyPaths]=useState<Set<string>>(()=>new Set()),[fileSaving,setFileSaving]=useState(false),[folderPermissionRequired,setFolderPermissionRequired]=useState(false);
 const [filter,setFilter]=useState(""),[task,setTask]=useState(""),[effort,setEffort]=useState<"low"|"medium"|"high">("medium");
 const [messages,setMessages]=useState<AgentMessage[]>([]),[steps,setSteps]=useState<AgentStep[]>([]),[sources,setSources]=useState<ChatSource[]>([]),[attachments,setAttachments]=useState<File[]>([]);
 const stepsRef=useRef<AgentStep[]>([]);
 const changeSteps=useCallback((update:AgentStep[]|((current:AgentStep[])=>AgentStep[]))=>{const next=typeof update==="function"?update(stepsRef.current):update;stepsRef.current=next;setSteps(next);},[]);
 const [busy,setBusy]=useState(false),[scanning,setScanning]=useState(false),[applying,setApplying]=useState(false),[recording,setRecording]=useState(false),[transcribing,setTranscribing]=useState(false),[notice,setNotice]=useState("");
 const [expanded,setExpanded]=useState(true),[reviewOpen,setReviewOpen]=useState(true),[sideTab,setSideTab]=useState<"files"|"changes"|"history">("files"),[mobileTab,setMobileTab]=useState<"files"|"editor"|"agent">("agent");
 const [workspaceView,setWorkspaceView]=useState<"code"|"terminal"|"preview">("code"),[runnerConnected,setRunnerConnected]=useState(false),[runnerSession,setRunnerSession]=useState(""),[runnerProjectRoot,setRunnerProjectRoot]=useState(""),[runnerBusy,setRunnerBusy]=useState(false),[previewUrl,setPreviewUrl]=useState(""),[runnerLogs,setRunnerLogs]=useState<string[]>([]),[testResults,setTestResults]=useState<LocalTestResult[]>([]),[runnerNotice,setRunnerNotice]=useState("");
 const [activeTaskId,setActiveTaskId]=useState(""),[activeTaskTitle,setActiveTaskTitle]=useState(""),[historyItems,setHistoryItems]=useState<TaskHistoryItem[]>([]),[historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState(""),[deletingTaskId,setDeletingTaskId]=useState("");
 const [sidebarOpen,setSidebarOpen]=useState(false),[settingsOpen,setSettingsOpen]=useState(false),[previewPaneOpen,setPreviewPaneOpen]=useState(false);
 const [,startHistoryTransition]=useTransition();
 const historyRequestIdRef=useRef(0),historyAbortRef=useRef<AbortController|null>(null);
 useEffect(()=>()=>{historyRequestIdRef.current+=1;historyAbortRef.current?.abort();},[]);
 useEffect(()=>{
  const field=taskInputRef.current;if(!field)return;
  field.style.height="auto";
  field.style.height=Math.min(field.scrollHeight,112)+"px";
 },[task]);
  useEffect(()=>{
   const feed=agentFeedRef.current;
   if(!feed||(!busy&&!agentFeedPinned.current))return;
   const frame=requestAnimationFrame(()=>{
    if(agentFeedRef.current&&(busy||agentFeedPinned.current)){
     agentFeedRef.current.scrollTo({top:agentFeedRef.current.scrollHeight,behavior:"auto"});
    }
   });
   return()=>cancelAnimationFrame(frame);
  },[messages,steps,ops,sources,busy]);
  const permissionMode=useSyncExternalStore(subscribePermissionMode,getPermissionModeSnapshot,()=>"restricted");
  const setPermissionMode=useCallback((value:PermissionMode)=>{
   try{localStorage.setItem("tutorx:permission-mode",value);}catch{}
   window.dispatchEvent(new Event(PERMISSION_MODE_EVENT));
  },[]);
  const [agentWidth,setAgentWidth]=useState(560),[explorerWidth,setExplorerWidth]=useState(220);
 const layoutRef=useRef<HTMLDivElement|null>(null);
 const resizingPane=useRef<{pane:"agent"|"explorer";pointerX:number;width:number}|null>(null);

 const [collapsedFolders,setCollapsedFolders]=useState<Set<string>>(()=>new Set()),[confirmDeleteTaskId,setConfirmDeleteTaskId]=useState("");

 const refreshTaskHistory=async()=>{
  setHistoryLoading(true);setHistoryError("");
  try{
   const response=await fetch("/api/code-tasks",{cache:"no-store"});
   const data:unknown=await response.json().catch(()=>({}));
   if(!response.ok){
    const message=data&&typeof data==="object"&&"error" in data?String(data.error):"Task history could not be loaded.";
    throw new Error(message);
   }
   if(!Array.isArray(data))throw new Error("Task history returned an invalid response.");
   setHistoryItems(data as TaskHistoryItem[]);
  }catch(error){
   setHistoryError(error instanceof Error?error.message:"Task history could not be loaded.");
  }finally{setHistoryLoading(false);}
 };
 const persistTask=async(input:{id:string;title:string;status:"running"|"complete"|"error"|"applied";messages:AgentMessage[];steps:AgentStep[];snapshot:WorkspaceFile[];operations:Operation[];testResults:LocalTestResult[]},refresh=true)=>{
  if(root.current)await saveProjectHandle(input.id,root.current);
  const body={...input,projectRoot:folder};
  const response=await fetch("/api/code-tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(String(result.error??"Task history could not be saved."));
  if(refresh)await refreshTaskHistory();
 };
 const deleteTaskHistory=async(id:string)=>{
  setDeletingTaskId(id);
  try{
   const response=await fetch("/api/code-tasks/"+encodeURIComponent(id),{method:"DELETE"});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(String(result.error??"This task history could not be deleted."));
   setHistoryItems(current=>current.filter(item=>item.id!==id));
   await removeProjectHandle(id);
   if(activeTaskId===id){
    if(runnerSession)void localRunnerRequest("/session/close",{sessionId:runnerSession}).catch(()=>{});
    root.current=null;setFolder("");setFolderPermissionRequired(false);setFiles([]);setOps([]);setActivePath("");setEditor("");setOpenTabs([]);setAttachments([]);setDirtyPaths(new Set());
    setActiveTaskId("");setActiveTaskTitle("");syncTaskUrl(null,true);setMessages([]);changeSteps([]);setSources([]);setTestResults([]);setPreviewUrl("");setRunnerSession("");setRunnerLogs([]);
   }
   setNotice("Deleted the saved Tutor X task history.");
  }catch(error){setNotice(error instanceof Error?error.message:"Task history could not be deleted.");}
  finally{setDeletingTaskId("");setConfirmDeleteTaskId("");}
 };
 const discardStagedChanges=async()=>{
  if(!ops.length)return;
  setOps([]);setReviewOpen(false);setDirtyPaths(new Set());
  const restored=root.current?await scan(root.current):files;
  if(activeTaskId){
   try{await persistTask({id:activeTaskId,title:messages.find(item=>item.role==="user")?.content.slice(0,120)||"Coding task",status:"complete",messages,steps,snapshot:restored,operations:[],testResults});}
   catch(error){setNotice(error instanceof Error?error.message:"Changes were discarded locally but task history could not be updated.");return;}
  }
  setNotice(ops.some(op=>(op.type==="write"||op.type==="mkdir")&&op.saved)?"Pending changes were discarded. Previously auto-saved files and folders remain in your project.":"Unapproved staged changes were discarded. Nothing was written to your folder.");
 };
 const syncTaskUrl=(id:string|null,replace=false)=>{
   if(typeof window==="undefined")return;
   const url=new URL(window.location.href);
   // A Tutor X task belongs to the coding workspace, never /chat/{chatId}.
   url.pathname="/";
   url.searchParams.set("mode","code");
   if(id)url.searchParams.set("task",id);else url.searchParams.delete("task");
   const relative=url.pathname+url.search+url.hash;
   if(relative===window.location.pathname+window.location.search+window.location.hash)return;
   const state={...(window.history.state??{}),tutorConversationId:null,tutorXTaskId:id,workspaceMode:"code"};
   if(replace)window.history.replaceState(state,"",relative);else window.history.pushState(state,"",relative);
  };
  const loadTaskHistory=async(id:string)=>{
   historyAbortRef.current?.abort();
   const controller=new AbortController(),requestId=++historyRequestIdRef.current;
   historyAbortRef.current=controller;
   setHistoryLoading(true);
   try{
    const response=await fetch("/api/code-tasks/"+encodeURIComponent(id),{cache:"no-store",signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error??"Task history could not be loaded.");
    if(requestId!==historyRequestIdRef.current)return;
    const snapshot=Array.isArray(data.snapshot)?data.snapshot as WorkspaceFile[]:[];
    const savedOps=Array.isArray(data.operations)?data.operations as Operation[]:[];
    const writePaths=savedOps.filter((op:Operation)=>op.type==="write").map((op:Operation)=>op.path);
    const first=savedOps.find((op:Operation)=>op.type==="write");
    const fallback=snapshot.find(file=>file.path===(first?.path??""));
    const taskId=String(data.id??id),savedFolder=String(data.projectRoot??"");
    const storedHandle=await loadProjectHandle(taskId);
    let permission:PermissionState="denied";
    if(storedHandle){
     try{permission=await storedHandle.queryPermission?.({mode:"readwrite"})??"prompt";}catch{permission="prompt";}
    }
    syncTaskUrl(taskId,true);root.current=storedHandle;
    if(runnerSession)void localRunnerRequest("/session/close",{sessionId:runnerSession}).catch(()=>{});
    setPreviewUrl("");setRunnerSession("");setRunnerLogs([]);setRunnerNotice("");
    startHistoryTransition(()=>{
     setActiveTaskId(taskId);setActiveTaskTitle(String(data.title??"Saved task"));setFolder(storedHandle?.name||savedFolder);
     setFolderPermissionRequired(!storedHandle||permission!=="granted");
     setFiles(virtualChanges(snapshot,savedOps));setOps(savedOps);
     setMessages(Array.isArray(data.messages)?data.messages:[]);
     changeSteps(Array.isArray(data.steps)?data.steps:[]);setTestResults(Array.isArray(data.testResults)?data.testResults:[]);
     setOpenTabs(writePaths);setActivePath(writePaths[0]??snapshot[0]?.path??"");setEditingFile(false);setDirtyPaths(new Set());
     setEditor(first?.type==="write"?first.content:fallback?.content??"");
     setSideTab("files");setMobileTab("agent");setWorkspaceView("code");setPreviewPaneOpen(false);
     setNotice(storedHandle&&permission==="granted"?"Restored this task's saved project folder and access.":savedFolder?"This task remembers its project folder. Select it again to restore local access.":"Loaded saved task history.");
     setReviewOpen(true);
    });
   }catch(error){
    if(requestId===historyRequestIdRef.current&&!controller.signal.aborted)setNotice(error instanceof Error?error.message:"Task history could not be loaded.");
   }finally{
    if(requestId===historyRequestIdRef.current){setHistoryLoading(false);if(historyAbortRef.current===controller)historyAbortRef.current=null;}
   }
  };
 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{
   if(!active)return;
   const desktop=window.matchMedia("(min-width: 1280px)").matches;
   let expanded=desktop;
   try{const saved=localStorage.getItem("tutor:desktop-sidebar");if(saved==="closed")expanded=false;else if(saved==="open"&&desktop)expanded=true;}catch{}
   setSidebarOpen(expanded);
  });
  return()=>{active=false;};
 },[]);
 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{
   if(!active)return;
   try{
    const saved=JSON.parse(localStorage.getItem("tutorx:pane-sizes")||"{}") as {explorer?:unknown;agent?:unknown;editor?:unknown};
     if(typeof saved.explorer==="number"&&Number.isFinite(saved.explorer))setExplorerWidth(Math.max(176,Math.min(320,saved.explorer)));
     const savedAgent=saved.agent??saved.editor;
     if(typeof savedAgent==="number"&&Number.isFinite(savedAgent))setAgentWidth(Math.max(420,Math.min(720,savedAgent)));
   }catch{}
  });
  return()=>{active=false;};
 },[]);
 const persistPaneSizes=(nextAgent=agentWidth,nextExplorer=explorerWidth)=>{try{localStorage.setItem("tutorx:pane-sizes",JSON.stringify({agent:nextAgent,explorer:nextExplorer}));}catch{}};
 const beginPaneResize=(pane:"agent"|"explorer",event:ReactPointerEvent<HTMLDivElement>)=>{
   if(!window.matchMedia("(min-width: 1024px)").matches)return;
   event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);
   resizingPane.current={pane,pointerX:event.clientX,width:pane==="agent"?agentWidth:explorerWidth};
  };
  const movePaneResize=(event:ReactPointerEvent<HTMLDivElement>)=>{
   const active=resizingPane.current;if(!active)return;
   const delta=event.clientX-active.pointerX;
   if(active.pane==="agent")setAgentWidth(Math.max(420,Math.min(720,active.width+delta)));
   else setExplorerWidth(Math.max(176,Math.min(320,active.width+delta)));
  };
  const endPaneResize=()=>{resizingPane.current=null;persistPaneSizes();};
 const onPaneResizeKey=(pane:"agent"|"explorer",event:ReactKeyboardEvent<HTMLDivElement>)=>{
   const direction=event.key==="ArrowRight"?1:event.key==="ArrowLeft"?-1:0;if(!direction)return;
   event.preventDefault();
   if(pane==="agent"){
    const next=Math.max(420,Math.min(720,agentWidth+direction*12));
    setAgentWidth(next);persistPaneSizes(next,explorerWidth);
   }else{
    const next=Math.max(176,Math.min(320,explorerWidth+direction*12));
    setExplorerWidth(next);persistPaneSizes(agentWidth,next);
   }
  };
 const toggleSidebar=useCallback(()=>{
  setSidebarOpen(current=>{
   const next=!current;
   if(window.matchMedia("(min-width: 1024px)").matches){try{localStorage.setItem("tutor:desktop-sidebar",next?"open":"closed");}catch{}}
   return next;
  });
 },[]);
 const startNewTask=()=>{
  if(busy)return;
  if(activeTaskId&&root.current)void saveProjectHandle(activeTaskId,root.current);
  if(runnerSession)void localRunnerRequest("/session/close",{sessionId:runnerSession}).catch(()=>{});
  historyRequestIdRef.current+=1;historyAbortRef.current?.abort();setHistoryLoading(false);syncTaskUrl(null);
  root.current=null;setFolder("");setFolderPermissionRequired(false);setFiles([]);setOps([]);setActivePath("");setEditor("");setOpenTabs([]);setAttachments([]);setDirtyPaths(new Set());setEditingFile(false);
  setMessages([]);changeSteps([]);setSources([]);setTask("");setActiveTaskId("");setActiveTaskTitle("");setTestResults([]);setPreviewUrl("");setRunnerSession("");setRunnerLogs([]);setRunnerNotice("");
  setNotice("New task started. Select a project folder to begin; previous folders remain linked to their saved task history.");
  setSideTab("files");setWorkspaceView("code");setMobileTab("agent");setPreviewPaneOpen(false);
 };
 useEffect(()=>{
   let active=true;
   queueMicrotask(()=>{
    if(!active)return;
    void refreshTaskHistory();
    const taskId=new URLSearchParams(window.location.search).get("task");
    // Normalize legacy /chat/{id}?mode=code links to the Tutor X root.
    syncTaskUrl(taskId,true);
    if(taskId)void loadTaskHistory(taskId);
   });
   return()=>{active=false;};
   // The history loader is a one-time URL bootstrap; later selection is event-driven.
  },[]);
 useEffect(()=>{
  const handlePopState=()=>{
   const id=new URLSearchParams(window.location.search).get("task");
   if(id){if(id!==activeTaskId)void loadTaskHistory(id);return;}
   if(activeTaskId){
    if(runnerSession)void localRunnerRequest("/session/close",{sessionId:runnerSession}).catch(()=>{});
    historyRequestIdRef.current+=1;historyAbortRef.current?.abort();
    root.current=null;setFolder("");setFolderPermissionRequired(false);setFiles([]);setOps([]);setActivePath("");setEditor("");setOpenTabs([]);setAttachments([]);setDirtyPaths(new Set());
    setActiveTaskId("");setActiveTaskTitle("");setMessages([]);changeSteps([]);setSources([]);setTestResults([]);setPreviewUrl("");setRunnerSession("");setRunnerLogs([]);setRunnerNotice("");
   }
  };
  window.addEventListener("popstate",handlePopState);
  return()=>window.removeEventListener("popstate",handlePopState);
 },[activeTaskId]);
 useEffect(()=>{const input=taskInputRef.current;if(!input)return;input.style.height="auto";const maxHeight=112;input.style.height=Math.min(input.scrollHeight,maxHeight)+"px";input.style.overflowY=input.scrollHeight>maxHeight?"auto":"hidden";},[task]);
 const changedPaths=useMemo(()=>new Set(ops.map(op=>op.path)),[ops]);
  const completedStepCount=steps.filter(step=>step.status==="complete").length;
  const progressPercent=steps.length?Math.round(completedStepCount/steps.length*100):0;
 const summary=useMemo(()=>ops.reduce((acc,op)=>{acc[op.type]=(acc[op.type]??0)+1;return acc;},{} as Record<string,number>),[ops]);
 const hasPendingApply=ops.some(op=>op.type==="delete"||(op.type==="write"&&!op.saved)||(op.type==="mkdir"&&!op.saved));
  const scan=useCallback(async(handle:DirectoryLike):Promise<WorkspaceFile[]>=>{
  setScanning(true);
  try{
   const loaded:WorkspaceFile[]=[],candidates:Array<{path:string;handle:FileLike}>=[];
   let total=0,truncated=false;
   const walk=async(dir:DirectoryLike,prefix=""):Promise<void>=>{
    for await(const [name,item] of dir.entries()){
     const filePath=prefix?prefix+"/"+name:name;
     if(!safePath(filePath))continue;
     if(item.kind==="directory"){
      if(candidates.length<6000&&!OMIT_DIRS.has(name))await walk(item as DirectoryLike,filePath);
      else truncated=true;
      continue;
     }
     if(!isText(filePath))continue;
     if(candidates.length>=6000){truncated=true;continue;}
     candidates.push({path:filePath,handle:item as FileLike});
    }
   };
   await walk(handle);
   const rank=(filePath:string)=>{
    const name=filePath.split("/").at(-1)?.toLowerCase()??filePath.toLowerCase();
    if(filePath==="package.json")return 0;
    if(["package-lock.json","pnpm-lock.yaml","yarn.lock","bun.lock","bun.lockb"].includes(filePath))return 1;
    if(name==="package.json")return 2;
    if(["package-lock.json","pnpm-lock.yaml","yarn.lock","bun.lock","bun.lockb"].includes(name))return 3;
    if(!filePath.includes("/")&&/^(tsconfig|jsconfig|vite|next|postcss|tailwind|eslint|prettier|vitest|jest)/i.test(name))return 4;
    return 5;
   };
   candidates.sort((a,b)=>rank(a.path)-rank(b.path)||a.path.split("/").length-b.path.split("/").length||a.path.localeCompare(b.path));
   for(const candidate of candidates){
    if(loaded.length>=1500){truncated=true;break;}
    try{
     const file=await candidate.handle.getFile();
     if(file.size>240*1024||total+file.size>2*1024*1024){truncated=true;continue;}
     const content=await file.text();if(content.includes("\0"))continue;
     loaded.push({path:candidate.path,content,size:file.size});total+=file.size;
    }catch{}
   }
   loaded.sort((a,b)=>a.path.localeCompare(b.path));setFiles(loaded);
   const manifests=loaded.filter(file=>file.path.split("/").at(-1)?.toLowerCase()==="package.json");
   const note=manifests.length?"Project manifest(s) included for terminal and browser tasks.":"No package.json found in the loaded files; select the project folder containing package.json to run npm scripts or preview.";
   setNotice((truncated?"Loaded "+loaded.length+" text files. Large/binary files, secrets and generated folders were skipped.":"Loaded "+loaded.length+" text files. Secret files and dependency/build folders were excluded.")+" "+note);
   if(!loaded.some(file=>file.path===activePath)){setActivePath("");setEditor("");}
   return loaded;
  }catch(error){setNotice(error instanceof Error?error.message:"Could not read the selected folder.");return [];}
  finally{setScanning(false);}
 },[activePath]);
 const scanRef=useRef(scan);
  useEffect(()=>{scanRef.current=scan;},[scan]);
 const openFolder=useCallback(async()=>{
  try{
   const picker=(window as unknown as {showDirectoryPicker?:(options:{mode:"readwrite"})=>Promise<DirectoryLike>}).showDirectoryPicker;
   if(!picker){setNotice("Folder read/write needs Chrome or Edge with File System Access support. Individual files can still be attached.");return;}
   const handle=await picker({mode:"readwrite"});root.current=handle;if(runnerSession)void localRunnerRequest("/session/close",{sessionId:runnerSession}).catch(()=>{});syncTaskUrl(null,true);setActiveTaskId("");setActiveTaskTitle("");changeSteps([]);setSources([]);setTask("");setTestResults([]);setPreviewUrl("");setRunnerSession("");setRunnerLogs([]);setRunnerNotice("");setWorkspaceView("code");setPreviewPaneOpen(false);setFolderPermissionRequired(false);setFolder(handle.name);setCollapsedFolders(new Set());setOps([]);setFiles([]);setMessages([]);setActivePath("");setEditor("");setOpenTabs([]);setEditingFile(false);setDirtyPaths(new Set());await scan(handle);
  }catch(error){if(error instanceof Error&&error.name==="AbortError")return;setNotice(error instanceof Error?error.message:"Folder access was not granted.");}
 },[scan]);
 const restoreFolderAccess=useCallback(async()=>{
  try{
   let handle=root.current;
   if(!handle){
    const picker=(window as unknown as {showDirectoryPicker?:(options:{mode:"readwrite"})=>Promise<DirectoryLike>}).showDirectoryPicker;
    if(!picker){setNotice("This browser cannot restore folder access. Use Chrome or Edge and select the saved project folder.");return;}
    const chosen=await picker({mode:"readwrite"});
    if(folder&&chosen.name.toLowerCase()!==folder.toLowerCase()){
     setNotice("Choose the saved project folder (“"+folder+"”) to restore this task. The selected folder was not changed.");
     return;
    }
    handle=chosen;root.current=chosen;
   }
   let permission:PermissionState="granted";
   try{permission=await handle.requestPermission?.({mode:"readwrite"})??await handle.queryPermission?.({mode:"readwrite"})??"prompt";}catch{permission="denied";}
   if(permission!=="granted"){setFolderPermissionRequired(true);setNotice("Folder access was not granted. The task and its saved project location remain available.");return;}
   setFolderPermissionRequired(false);setFolder(handle.name);
   if(activeTaskId)await saveProjectHandle(activeTaskId,handle);
   const loaded=await scan(handle);
   const combined=virtualChanges(loaded,ops);
   setFiles(combined);
   const restoredPath=activePath&&combined.some(file=>file.path===activePath)?activePath:ops.find((op):op is Extract<Operation,{type:"write"}>=>op.type==="write")?.path??"";
   setActivePath(restoredPath);setEditor(combined.find(file=>file.path===restoredPath)?.content??"");
   setNotice("Reconnected to "+handle.name+". This task's project folder is restored.");
  }catch(error){if(error instanceof Error&&error.name==="AbortError")return;setNotice(error instanceof Error?error.message:"Could not restore access to the selected folder.");}
 },[scan,ops,activePath,folder,activeTaskId]);
 const onLocationClick=()=>{if(folderPermissionRequired)void restoreFolderAccess();else void openFolder();};
 useEffect(()=>()=>{try{speechRecognition.current?.abort();recorder.current?.stop();}catch{}media.current?.getTracks().forEach(track=>track.stop());},[]);
 useEffect(()=>{const receive=(event:MessageEvent)=>{const data=event.data as {source?:string;type?:string;detail?:Record<string,unknown>}|null;if(!data||data.source!=="tutorx-local-preview")return;const detail=data.detail??{};const line=data.type==="autofill-result"?"Auto-filled "+String(detail.filled??0)+" field(s); skipped "+String(detail.skipped??0)+".":data.type==="preview-ready"?"Browser preview ready: "+String(detail.title??detail.url??"loaded"):String(data.type??"browser event")+": "+String(detail.message??detail.url??"");if(line)setRunnerLogs(current=>[...current.slice(-80),line]);};window.addEventListener("message",receive);return()=>window.removeEventListener("message",receive);},[]);

 const refresh=async()=>{if(root.current)await scan(root.current);};
 const saveWorkspaceFile=async(path:string,content:string,notify=true)=>{
  const handle=root.current;
  if(!handle){setNotice("Reopen the project folder to grant write access before saving this file.");return false;}
  const safe=safePath(path);
  if(!safe||safe!==path){setNotice("This file path is protected and cannot be saved.");return false;}
  setFileSaving(true);
  try{
   const parts=path.split("/"),leaf=parts.pop()!;
   let dir=handle;
   for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true});
   const target=await dir.getFileHandle(leaf,{create:true});
   const writer=await target.createWritable();
   await writer.write(content);await writer.close();
   const operation:Operation={type:"write",path,content,created:!files.some(file=>file.path===path),saved:true};
   const nextOps=mergeOps(ops,[operation]);
   setOps(nextOps);
   setFiles(current=>current.some(file=>file.path===path)
    ?current.map(file=>file.path===path?{...file,content,size:new Blob([content]).size}:file)
    :[...current,{path,content,size:new Blob([content]).size}].sort((a,b)=>a.path.localeCompare(b.path)));
   setOpenTabs(current=>current.includes(path)?current:[...current,path]);
   setDirtyPaths(current=>{const next=new Set(current);next.delete(path);return next;});
   if(notify)setNotice("Saved "+path+" to "+folder+".");
   else setNotice("Auto-saved "+path+".");
   if(activeTaskId){
    const historyTitle=activeTaskTitle||messages.find(item=>item.role==="user")?.content.slice(0,120)||"Coding task";
    try{
     await persistTask({id:activeTaskId,title:historyTitle,status:"complete",messages,steps:stepsRef.current,snapshot:virtualChanges(files,[operation]),operations:nextOps,testResults});
    }catch(error){
     setNotice("File saved to disk, but the existing task history could not be updated: "+(error instanceof Error?error.message:"database unavailable"));
    }
   }
   return true;
  }catch(error){
   if(!notify)setAutoSave(false);
   setNotice(error instanceof Error?"Could not save "+path+": "+error.message:"Could not save this file.");
   return false;
  }finally{setFileSaving(false);}
 };
 useEffect(()=>{
  if(!autoSave||!editingFile||!activePath||!dirtyPaths.has(activePath)||fileSaving||!root.current)return;
  const timeout=window.setTimeout(()=>{void saveWorkspaceFile(activePath,editor,false);},750);
  return()=>window.clearTimeout(timeout);
 },[autoSave,editingFile,activePath,editor,dirtyPaths,fileSaving,folder,activeTaskId,activeTaskTitle,saveWorkspaceFile]);

 const apply=async()=>{
  const handle=root.current;if(!handle||!ops.length)return;setApplying(true);setNotice("");
  try{
   const parent=async(path:string)=>{const parts=path.split("/"),leaf=parts.pop()!;let dir=handle;for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true});return {dir,leaf};};
   for(const op of ops){const path=safePath(op.path);if(!path||path!==op.path)throw new Error("Unsafe file path: "+op.path);
    if(op.type==="mkdir"){if(!op.saved){let dir=handle;for(const part of path.split("/"))dir=await dir.getDirectoryHandle(part,{create:true});}}
    else if(op.type==="delete"){const p=await parent(path);await p.dir.removeEntry(p.leaf,{recursive:false});}
    else if(!op.saved){const p=await parent(path);const file=await p.dir.getFileHandle(p.leaf,{create:true});const writer=await file.createWritable();await writer.write(op.content);await writer.close();}
   }
   const appliedOps=[...ops];setOps([]);setReviewOpen(false);await scan(handle);setNotice("Changes applied to "+folder+".");if(activeTaskId){try{await persistTask({id:activeTaskId,title:messages.find(item=>item.role==="user")?.content.slice(0,120)||"Coding task",status:"applied",messages,steps,snapshot:virtualChanges(files,appliedOps),operations:[],testResults});}catch(error){setNotice(error instanceof Error?error.message:"Files were applied but history update failed.");}}
  }catch(error){setNotice(error instanceof Error?error.message:"Some changes could not be applied. Your staged changes are still available.");}
  finally{setApplying(false);}
 };
 const syncRunnerWorkspace=async(snapshot:WorkspaceFile[])=>{
  const result=await localRunnerRequest("/workspace",{rootLabel:folder,previousSessionId:runnerSession,files:snapshot.map(file=>({path:file.path,content:file.content}))});
  const sessionId=String(result.sessionId??"");if(!sessionId)throw new Error("The local runner did not create a test workspace.");
  const projectRoot=String(result.projectRoot??"");
  setRunnerSession(sessionId);setRunnerProjectRoot(projectRoot);setRunnerConnected(true);
  return {sessionId,projectRoot,packageManager:String(result.packageManager??"npm"),scripts:(result.scripts&&typeof result.scripts==="object"?result.scripts:{}) as Record<string,string>,hasPackageJson:result.hasPackageJson===true};
 };
 const runWorkspaceChecks=async(snapshot:WorkspaceFile[]):Promise<LocalTestResult[]>=>{
   setRunnerBusy(true);setRunnerNotice("Syncing selected project to the local test sandbox…");setWorkspaceView("terminal");setPreviewPaneOpen(true);setMobileTab("editor");
   setRunnerLogs(current=>[...current,"--- Syncing workspace snapshot ---"]);
   try{
    const workspace=await syncRunnerWorkspace(snapshot),sessionId=workspace.sessionId;
    if(!workspace.hasPackageJson){
     setRunnerNotice("No package.json found. Starting an isolated static browser preview; npm checks are not applicable.");
     const preview=await startPreview(snapshot,sessionId);
     const result:LocalTestResult={script:"static preview",ok:preview.ok,exitCode:preview.ok?0:1,output:preview.output};
     setTestResults([result]);
     setRunnerNotice(preview.ok?"Static browser preview is running. No npm scripts were present.":preview.output);
     return [result];
    }
    setRunnerNotice("Installing dependencies with "+workspace.packageManager+(workspace.projectRoot?" · "+workspace.projectRoot:"")+"…");
    const install=await localRunnerRequest("/install",{sessionId,permissionMode});
    const installOutput=String(install.output??"");
    setRunnerLogs(current=>[...current,"$ "+workspace.packageManager+" install · "+(permissionMode==="full"?"Full lifecycle scripts":"Restricted · --ignore-scripts"),installOutput||"Dependency install finished."]);
    if(install.ok!==true){setRunnerNotice("Dependency installation failed. See terminal output.");return [{script:"install",ok:false,exitCode:Number(install.exitCode??1),output:installOutput}];}
    if(install.skipped===true){setRunnerNotice(String(install.output??"No package.json was found."));return [];}
    const preferred=["typecheck","type-check","check","lint","test","test:unit","test:integration","test:e2e","build","validate"];
    const verifyPattern=/(^|[:._-])(typecheck|type-check|types|check|lint|test|unit|integration|e2e|build|validate|verify|format-check|formatcheck)([:._-]|$)/i;
    const longRunningPattern=/(^|[:._-])(watch|dev|start|serve|preview|storybook|deploy|release|prepare|preinstall|postinstall)([:._-]|$)/i;
    const discoveredScripts=Object.keys(workspace.scripts).filter(name=>verifyPattern.test(name)&&!longRunningPattern.test(name));
    const scripts=[...new Set([...preferred.filter(name=>typeof workspace.scripts[name]==="string"),...discoveredScripts])];
    const results:LocalTestResult[]=[];
    if(!scripts.length)setRunnerNotice("Dependencies installed. No standard check scripts were declared; Tutor X will verify that the project preview starts.");
    for(const script of scripts){
     setRunnerNotice("Running "+workspace.packageManager+" run "+script+" …");
     setRunnerLogs(current=>[...current,"","$ "+workspace.packageManager+" run "+script]);
     const result=await localRunnerRequest("/run",{sessionId,script});
     const item:LocalTestResult={script,ok:result.ok===true,exitCode:Number(result.exitCode??1),output:String(result.output??"")};
     results.push(item);setRunnerLogs(current=>[...current,item.output||("Exit code "+item.exitCode)]);
    }
    if(results.every(item=>item.ok)){
     setRunnerNotice("Checks passed. Starting the project preview in the same sandbox…");
     const preview=await startPreview(snapshot,sessionId);
     results.push({script:"preview",ok:preview.ok,exitCode:preview.ok?0:1,output:preview.output});
    }
    setTestResults(results);
    const passed=results.filter(item=>item.ok).length,failed=results.length-passed;
    setRunnerNotice(failed?passed+" check(s) passed; "+failed+" failed. Tutor X will send the failure output into an automatic repair pass.":passed+" verification step(s), including preview startup, passed.");
    return results;
   }catch(error){const message=error instanceof Error?error.message:"Local terminal checks failed.";setRunnerNotice(message);setRunnerLogs(current=>[...current,message]);return [{script:"local runner",ok:false,exitCode:1,output:message}];}
   finally{setRunnerBusy(false);}
  };
  const startPreview=async(snapshotOverride?:WorkspaceFile[],existingSessionId?:string):Promise<{ok:boolean;output:string}>=>{
   const usingCheckSession=Boolean(existingSessionId);
   if(runnerBusy&&!usingCheckSession)return {ok:false,output:"The local runner is already executing another task."};
   if(!usingCheckSession)setRunnerBusy(true);
   setRunnerNotice("Preparing a local preview from the selected project…");
   try{
    await localRunnerRequest("/health");setRunnerConnected(true);
    let sessionId=existingSessionId??"";
    if(!sessionId){
     const workspace=await syncRunnerWorkspace(snapshotOverride??virtualChanges(files,ops));
     sessionId=workspace.sessionId;
     if(workspace.hasPackageJson){
      setRunnerNotice("Installing dependencies in local sandbox"+(workspace.projectRoot?" · "+workspace.projectRoot:"")+"…");
      const install=await localRunnerRequest("/install",{sessionId,permissionMode});
      setRunnerLogs(current=>[...current,String(install.output??"")]);
      if(install.ok!==true)throw new Error("Dependency installation failed. See Terminal tab.");
     }else{
      setRunnerNotice("Starting the static HTML/CSS/JavaScript project in the isolated preview.");
     }
    }
    const result=await localRunnerRequest("/preview/start",{sessionId});
    if(result.ok!==true)throw new Error(String(result.error??"The preview server did not start."));
    const url=String(result.url??"");setPreviewUrl(url);setWorkspaceView("preview");setMobileTab("editor");setPreviewPaneOpen(true);setRunnerNotice("Preview is running from the isolated project copy.");setRunnerConnected(true);
    return {ok:true,output:"Preview server started successfully at "+url+"."};
   }catch(error){
    const message=error instanceof Error?error.message:"Could not start local preview.";
    setRunnerNotice(message);setRunnerLogs(current=>[...current,message]);
    return {ok:false,output:message};
   }finally{if(!usingCheckSession)setRunnerBusy(false);}
  };
  const connectRunner=async()=>{
  setRunnerBusy(true);setRunnerNotice("Connecting to the local device runner…");
  try{const result=await localRunnerRequest("/health");if(result.ok!==true)throw new Error("Local runner health check failed.");setRunnerConnected(true);setRunnerNotice("Connected to the local runner. Test and preview jobs use an isolated copy of the selected folder.");setWorkspaceView("terminal");setPreviewPaneOpen(true);setMobileTab("editor");}
  catch(error){const message=error instanceof Error?error.message:"Could not connect to the local runner.";setRunnerConnected(false);setRunnerNotice(message+" Start npm run dev on this device; for a hosted Tutor page, allow its exact origin in TUTORX_ALLOWED_ORIGIN.");}
  finally{setRunnerBusy(false);}
 };
 const runAgentPass=async(prompt:string,snapshot:WorkspaceFile[],assistantId:string,filesToAttach:File[]=[],onProgress?:(operations:Operation[],content:string,error?:string)=>void):Promise<{operations:Operation[];content:string;error?:string}>=>{
  const form=new FormData();form.set("task",prompt);form.set("effort",effort);form.set("permissionMode",permissionMode);form.set("workspace",JSON.stringify(snapshot.map(file=>({path:file.path,content:file.content}))));filesToAttach.forEach(file=>form.append("attachments",file));
  const response=await fetch("/api/code-agent",{method:"POST",body:form});
  if(!response.ok||!response.body){const data=await response.json().catch(()=>({}));throw new Error(String(data.error??"The coding agent could not start."));}
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="",taskOperations:Operation[]=[],streamedContent="",streamError="";
  let pendingRenderText="",renderFrame:number|null=null;
  const flushRenderedText=()=>{
   if(renderFrame!==null){cancelAnimationFrame(renderFrame);renderFrame=null;}
   const delta=pendingRenderText;pendingRenderText="";
   if(delta)setMessages(current=>current.map(item=>item.id===assistantId?{...item,content:item.content+delta}:item));
  };
  const queueRenderedText=(delta:string)=>{
   pendingRenderText+=delta;
   if(renderFrame===null)renderFrame=requestAnimationFrame(()=>{renderFrame=null;flushRenderedText();});
  };
  const process=(raw:string)=>{
   const line=raw.split(/\r?\n/).find(value=>value.startsWith("data:"));if(!line)return;
   let event:Record<string,unknown>;try{event=JSON.parse(line.slice(5).trim()) as Record<string,unknown>;}catch{return;}
   if(event.type==="status"){const failed=String(event.kind??"")==="error";const step:AgentStep={id:crypto.randomUUID(),label:String(event.label??"Working"),detail:typeof event.detail==="string"?event.detail:undefined,kind:String(event.kind??"tool"),status:failed?"error":"active"};changeSteps(current=>[...current.map(item=>item.status==="active"?{...item,status:failed?"error" as const:"complete" as const}:item),step]);}
   else if(event.type==="token"){const token=String(event.token??"");streamedContent+=token;queueRenderedText(token);}
   else if(event.type==="reset"){if(renderFrame!==null)cancelAnimationFrame(renderFrame);renderFrame=null;pendingRenderText="";streamedContent="";setMessages(current=>current.map(item=>item.id===assistantId?{...item,content:""}:item));}
   else if(event.type==="sources")setSources(Array.isArray(event.sources)?event.sources as ChatSource[]:[]);
    else if(event.type==="heartbeat"){/* Keep the streaming connection active during long tool/model calls. */}
   else if(event.type==="changes"){
    const incoming=Array.isArray(event.operations)?event.operations as Operation[]:[];
    taskOperations=mergeOps(taskOperations,incoming);
    setOps(current=>mergeOps(current,incoming));
    setFiles(current=>virtualChanges(current,incoming));
    const writes=incoming.filter((op):op is Extract<Operation,{type:"write"}>=>op.type==="write");
    if(writes.length){
     setOpenTabs(current=>Array.from(new Set([...current,...writes.map(op=>op.path)])));
     const activeWrite=writes.find(op=>op.path===activePath),firstWrite=writes[0];
     if(activeWrite)setEditor(activeWrite.content);
     else if(!activePath){setActivePath(firstWrite.path);setEditor(firstWrite.content);setMobileTab("editor");}
    }
    const deleted=incoming.filter(op=>op.type==="delete").map(op=>op.path);
    if(deleted.length)setOpenTabs(current=>current.filter(path=>!deleted.includes(path)));
    if(incoming.length)setNotice(incoming.length+" file change(s) staged. Open any changed file in its tab to review it.");
   }
   else if(event.type==="error")streamError=String(event.message??"The coding agent failed.");
   else if(event.type==="done"){
    if(event.summaryFallback===true){if(renderFrame!==null)cancelAnimationFrame(renderFrame);renderFrame=null;pendingRenderText="";streamedContent="";setMessages(current=>current.map(item=>item.id===assistantId?{...item,content:""}:item));}
    changeSteps(current=>current.map(item=>item.status==="active"?{...item,status:"complete"}:item));
   }
   onProgress?.(taskOperations,streamedContent,streamError||undefined);
  };
  while(true){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const frames=buffer.split(/\r?\n\r?\n/);buffer=frames.pop()??"";for(const frame of frames)process(frame);}
  if(buffer.trim())process(buffer);
  flushRenderedText();
  return {operations:taskOperations,content:streamedContent,error:streamError||undefined};
 };
 const send=async()=>{
  const prompt=task.trim();if(!prompt||busy)return;if(!root.current||folderPermissionRequired){setNotice("Restore access to your selected project folder before starting a coding task.");return;}
  agentFeedPinned.current=true;
  setPreviewPaneOpen(true);setWorkspaceView("code");setMobileTab("agent");
  setBusy(true);setNotice("");setSources([]);
  const userId=crypto.randomUUID(),assistantId=crypto.randomUUID(),taskId=activeTaskId||crypto.randomUUID(),historyTitle=activeTaskTitle||prompt.slice(0,120)||"Coding task",initialSnapshot=virtualChanges(files,ops);
  void saveProjectHandle(taskId,root.current);
  const userMessage:AgentMessage={id:userId,role:"user",content:prompt};
  setActiveTaskId(taskId);setActiveTaskTitle(current=>current||historyTitle);syncTaskUrl(taskId);
  setMessages(current=>[...current,userMessage,{id:assistantId,role:"assistant",content:""}]);
  setTask("");changeSteps(current=>[...current.map(step=>step.status==="active"?{...step,status:"complete" as const}:step),{id:crypto.randomUUID(),label:activeTaskId?"Continuing the current task":"Preparing workspace context",detail:files.length+" files · "+folder,kind:"preparing",status:"active"}]);setExpanded(true);
  const previousContext=messages.slice(-8).map(item=>(item.role==="user"?"User":"Tutor X")+": "+item.content.slice(-1800)).join("\n\n");
  const contextBudget=Math.max(0,11_500-prompt.length-180);
  const agentPrompt=previousContext&&contextBudget>0?"Previous messages in this same Tutor X task (context only; the latest instruction takes priority):\n"+previousContext.slice(-contextBudget)+"\n\nLatest user instruction:\n"+prompt:prompt;
  let currentSnapshot=initialSnapshot,allOperations:Operation[]=[...ops],generatedOperations:Operation[]=[],finalContent="",finalTestResults:LocalTestResult[]=[...testResults];
  let progressTimer:number|undefined,progressWrite=Promise.resolve(),progressMessages:AgentMessage[]=[...messages,userMessage,{id:assistantId,role:"assistant",content:""}];
  const queueProgress=(messageId:string,passOperations:Operation[],content:string)=>{
   allOperations=mergeOps(allOperations,passOperations);currentSnapshot=virtualChanges(initialSnapshot,allOperations);
   progressMessages=progressMessages.map(item=>item.id===messageId?{...item,content}:item);
   if(progressTimer!==undefined)window.clearTimeout(progressTimer);
   progressTimer=window.setTimeout(()=>{
    const payload={id:taskId,title:historyTitle,status:"running" as const,messages:progressMessages,steps:stepsRef.current,snapshot:currentSnapshot,operations:allOperations,testResults:finalTestResults};
    progressWrite=progressWrite.catch(()=>{}).then(()=>persistTask(payload,false)).catch(error=>setNotice("Task is running, but its latest recovery checkpoint could not be saved: "+(error instanceof Error?error.message:"history unavailable")));
   },900);
  };
  const flushProgress=async()=>{if(progressTimer!==undefined){window.clearTimeout(progressTimer);progressTimer=undefined;}await progressWrite.catch(()=>{});};
  const progressFor=(messageId:string)=>(passOperations:Operation[],content:string)=>queueProgress(messageId,passOperations,content);
  try{
   try{await persistTask({id:taskId,title:historyTitle,status:"running",messages:progressMessages,steps:stepsRef.current,snapshot:currentSnapshot,operations:allOperations,testResults:finalTestResults});}
   catch(error){setNotice("Task is running, but its recovery snapshot could not be saved: "+(error instanceof Error?error.message:"history unavailable"));}
   let localChecksAvailable=runnerConnected;
   if(!localChecksAvailable){try{const health=await localRunnerRequest("/health");localChecksAvailable=health.ok===true;if(localChecksAvailable)setRunnerConnected(true);}catch{/* Local terminal checks remain optional until the device runner connects. */}}
   const first=await runAgentPass(agentPrompt,initialSnapshot,assistantId,attachments,progressFor(assistantId));
   allOperations=mergeOps(allOperations,first.operations);generatedOperations=mergeOps(generatedOperations,first.operations);currentSnapshot=virtualChanges(initialSnapshot,allOperations);finalContent=first.content;
   if(first.error)throw new Error(first.error);
   const projectHasManifest=initialSnapshot.some(file=>file.path.toLowerCase()==="package.json"||file.path.toLowerCase().endsWith("/package.json"));
   const verificationUnavailable=!localChecksAvailable;
   if(verificationUnavailable){
    setRunnerNotice(projectHasManifest
      ?"The project changes will still be saved according to the selected access mode. Connect the Tutor X local runner to run npm checks and start the browser preview."
      :"The project changes will still be saved. Connect the Tutor X local runner to start a local browser preview.");
   }
   if(localChecksAvailable&&first.operations.length){
    let checks=await runWorkspaceChecks(currentSnapshot),repairRound=0;finalTestResults=checks;queueProgress(assistantId,allOperations,finalContent);
    while(checks.some(item=>!item.ok)&&repairRound<5){
     repairRound++;const failures=checks.filter(item=>!item.ok);
     const repairId=crypto.randomUUID(),repairMessage:AgentMessage={id:repairId,role:"assistant",content:"Local checks found errors. Repair pass "+repairRound+" is running with the failure logs."};
     progressMessages=[...progressMessages,repairMessage];setMessages(current=>[...current,repairMessage]);
     changeSteps(current=>[...current,{id:crypto.randomUUID(),label:"Repairing local test failures",detail:"Automatic repair pass "+repairRound+" of 5",kind:"repair",status:"active"}]);
     const repairPrompt="Continue the current task and fix the actual errors below. Treat the previous task discussion and latest user instruction as the requirements; do not regress completed work. Inspect files, correct root causes, and run another verification cycle. This is automatic repair round "+repairRound+" of 5. Do not claim tests pass unless they are rerun successfully.\n\nTask and conversation context:\n"+agentPrompt+"\n\nLocal test failures:\n"+failures.map(item=>"\n--- "+item.script+" (exit "+item.exitCode+") ---\n"+item.output.slice(-12000)).join("\n");
     const repair=await runAgentPass(repairPrompt,currentSnapshot,repairId,[],progressFor(repairId));
     allOperations=mergeOps(allOperations,repair.operations);generatedOperations=mergeOps(generatedOperations,repair.operations);currentSnapshot=virtualChanges(initialSnapshot,allOperations);
     if(repair.error)throw new Error(repair.error);
     if(!repair.operations.length)throw new Error("Local checks are still failing, but Tutor X did not produce a corrective file change. Review the Terminal output and continue the saved task.");
     checks=await runWorkspaceChecks(currentSnapshot);finalTestResults=checks;queueProgress(repairId,repair.operations,repair.content);
    }
    if(checks.some(item=>!item.ok)){
     const failures=checks.filter(item=>!item.ok).map(item=>item.script+" (exit "+item.exitCode+")").join(", ");
     setRunnerNotice("Some checks still fail after five repair passes: "+failures);
     throw new Error("Local verification did not pass after five repair passes: "+failures+". The staged changes and test logs are saved in task history.");
    }
   }
   // Persist generated writes/folders only after the agent and available repair checks complete. Deletions stay staged for review.
   const handle=root.current;
   if(!handle)throw new Error("Reopen the selected project folder to allow Tutor X to save generated files.");
   const savedGenerated:Operation[]=[],savedDeletes:Operation[]=[];
   if(permissionMode!=="ask"){
    for(const operation of generatedOperations){
     const safe=safePath(operation.path);
     if(!safe||safe!==operation.path)throw new Error("Tutor X refused an unsafe generated path: "+operation.path);
     if(operation.type==="mkdir"){
      let directory=handle;
      for(const part of safe.split("/"))directory=await directory.getDirectoryHandle(part,{create:true});
      savedGenerated.push({...operation,saved:true});
     }else if(operation.type==="write"){
      const parts=safe.split("/"),leaf=parts.pop()!;
      let directory=handle;
      for(const part of parts)directory=await directory.getDirectoryHandle(part,{create:true});
      const target=await directory.getFileHandle(leaf,{create:true});
      const writer=await target.createWritable();
      await writer.write(operation.content);await writer.close();
      savedGenerated.push({...operation,saved:true});
      setFiles(current=>current.some(file=>file.path===safe)?current.map(file=>file.path===safe?{...file,content:operation.content,size:new Blob([operation.content]).size}:file):[...current,{path:safe,content:operation.content,size:new Blob([operation.content]).size}].sort((x,y)=>x.path.localeCompare(y.path)));
      setOpenTabs(current=>current.includes(safe)?current:[...current,safe]);
      setDirtyPaths(current=>{const next=new Set(current);next.delete(safe);return next;});
     }else if(operation.type==="delete"&&permissionMode==="full"&&!verificationUnavailable){
      const parts=safe.split("/"),leaf=parts.pop()!;
      let directory=handle;
      for(const part of parts)directory=await directory.getDirectoryHandle(part);
      await directory.removeEntry(leaf,{recursive:false});
      savedDeletes.push(operation);
     }
    }
   }
   if(savedGenerated.length||savedDeletes.length){
    allOperations=allOperations.filter(item=>!savedDeletes.some(deleted=>deleted.path===item.path));
    allOperations=mergeOps(allOperations,savedGenerated);
    generatedOperations=[...savedGenerated,...generatedOperations.filter(item=>item.type==="delete"&&!savedDeletes.some(deleted=>deleted.path===item.path))];
    currentSnapshot=virtualChanges(initialSnapshot,allOperations);
    setOps(current=>mergeOps(current,savedGenerated).filter(item=>!savedDeletes.some(deleted=>deleted.path===item.path)));
   }
   if(permissionMode==="ask"){
    setNotice(generatedOperations.length+" change(s) are ready for your approval. Nothing was written to your selected folder.");
   }else if(permissionMode==="full"){
    setNotice(savedGenerated.filter(item=>item.type==="write").length+" file(s) and "+savedDeletes.length+" deletion(s) applied to "+folder+".");
   }else if(savedGenerated.length){
    setNotice(savedGenerated.filter(item=>item.type==="write").length+" generated file(s) auto-saved to "+folder+"."+(allOperations.some(item=>item.type==="delete")?" File deletions are still waiting for your review.":""));
   }
   if(verificationUnavailable){
    const note=projectHasManifest
      ?"\n\n**Verification not run:** the Tutor X local runner is not connected, so npm checks and browser preview were not executed. The generated files were still saved according to the selected access mode."
      :"\n\n**Preview not run:** the Tutor X local runner is not connected. The generated files were still saved according to the selected access mode.";
    finalContent=(finalContent||"The task implementation is complete.")+note;
   }
   if(verificationUnavailable&&permissionMode==="full"&&generatedOperations.some(item=>item.type==="delete")){
    setNotice("Generated files were auto-saved. File deletions remain staged because local verification was unavailable.");
   }
   if(!finalContent.trim())finalContent="The task completed. Generated file changes were automatically saved to your selected folder.";
   progressMessages=progressMessages.map(item=>item.id===assistantId?{...item,content:finalContent}:item);
   setMessages(current=>current.map(item=>item.id===assistantId?{...item,content:finalContent}:item));
   changeSteps(current=>current.map(item=>item.status==="active"?{...item,status:"complete"}:item));setSideTab("changes");setReviewOpen(true);
   await flushProgress();
   await persistTask({id:taskId,title:historyTitle,status:"complete",messages:progressMessages,steps:stepsRef.current,snapshot:currentSnapshot,operations:allOperations,testResults:finalTestResults});
  }catch(error){
   await flushProgress();
   const message=error instanceof Error?error.message:"The coding task failed.";
   progressMessages=progressMessages.map(item=>item.id===assistantId?{...item,content:item.content?item.content+"\n\n"+message:message}:item);
   setMessages(current=>current.map(item=>item.id===assistantId?{...item,content:item.content?item.content+"\n\n"+message:message}:item));
   changeSteps(current=>[...current.map(item=>item.status==="active"?{...item,status:"error" as const}:item),{id:crypto.randomUUID(),label:"Task stopped",detail:message,kind:"error",status:"error"}]);
   try{await persistTask({id:taskId,title:historyTitle,status:"error",messages:progressMessages,steps:stepsRef.current,snapshot:currentSnapshot,operations:allOperations,testResults:finalTestResults});}
   catch(saveError){setNotice(saveError instanceof Error?saveError.message:"Task failed and could not be saved to history.");}
  }finally{if(progressTimer!==undefined)window.clearTimeout(progressTimer);setBusy(false);setAttachments([]);}
 };
 const voiceInput=async()=>{
  if(recording){speechRecognition.current?.stop();speechRecognition.current=null;recorder.current?.stop();setNotice("Finishing transcription… your recognized words remain visible in the task box.");return;}
  if(transcribing)return;
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});media.current=stream;chunks.current=[];dictationBase.current=task.trimEnd();
   const Recognition=(window as SpeechRecognitionWindow).SpeechRecognition||(window as SpeechRecognitionWindow).webkitSpeechRecognition;
   if(Recognition){
    try{const recognition=new Recognition();recognition.continuous=true;recognition.interimResults=true;recognition.lang=navigator.language||"en-US";
     recognition.onresult=event=>{const finalParts:string[]=[],interimParts:string[]=[];for(let index=0;index<event.results.length;index++){const result=event.results[index],text=result?.[0]?.transcript?.trim();if(text)(result.isFinal?finalParts:interimParts).push(text);}const liveText=[...finalParts,...interimParts].join(" ").trim(),base=dictationBase.current;setTask([base,liveText].filter(Boolean).join(base&&liveText?" ":""));};
     recognition.onerror=event=>{if(event.error&&event.error!=="no-speech"&&event.error!=="aborted")setNotice("Live word preview paused ("+event.error+"). Final transcription will still run when you stop.");};recognition.start();speechRecognition.current=recognition;
    }catch{speechRecognition.current=null;}
   }
   const instance=new MediaRecorder(stream,{mimeType:MediaRecorder.isTypeSupported("audio/webm;codecs=opus")?"audio/webm;codecs=opus":undefined});recorder.current=instance;
   instance.ondataavailable=event=>{if(event.data.size)chunks.current.push(event.data);};
   instance.onstop=async()=>{
    stream.getTracks().forEach(track=>track.stop());media.current=null;recorder.current=null;
    speechRecognition.current?.stop();speechRecognition.current=null;setRecording(false);
    const blob=new Blob(chunks.current,{type:instance.mimeType||"audio/webm"});chunks.current=[];
    if(!blob.size)return;
    setTranscribing(true);setNotice("Checking the live words against the full audio transcription…");
    try{
     const audio=new File([blob],"tutor-x-voice.webm",{type:blob.type});
     const form=new FormData();form.append("audio",audio);
     const response=await fetch("/api/transcribe",{method:"POST",body:form});
     const result=await response.json() as {text?:string;error?:string};
     if(!response.ok)throw new Error(result.error||"Voice transcription failed.");
     const base=dictationBase.current,text=String(result.text??"").trim();
     setTask([base,text].filter(Boolean).join(base&&text?" ":""));
     setNotice("Transcript ready. Review or edit the task text before sending.");
    }catch(error){setNotice(error instanceof Error?error.message:"Could not transcribe the recording.");}
    finally{setTranscribing(false);dictationBase.current="";}
   };
   instance.start();setRecording(true);
   setNotice(speechRecognition.current?"Listening — words will appear live in the task box. Press the microphone to finish.":"Listening — the full transcript will appear when you stop.");
  }catch(error){setNotice(error instanceof Error?error.message:"Microphone access is unavailable.");}
 };
 const filteredFiles=filter.trim()?files.filter(file=>file.path.toLowerCase().includes(filter.trim().toLowerCase())):files;
 const stagedFolders=useMemo(()=>ops.filter((op):op is Extract<Operation,{type:"mkdir"}>=>op.type==="mkdir").map(op=>op.path),[ops]);
 const fileTree=useMemo(()=>buildFileTree(filteredFiles,stagedFolders),[filteredFiles,stagedFolders]);
 const toggleFolder=(path:string)=>setCollapsedFolders(current=>{const next=new Set(current);if(next.has(path))next.delete(path);else next.add(path);return next;});
 const openTreeFile=(file:WorkspaceFile)=>{setPreviewPaneOpen(true);setWorkspaceView("code");setOpenTabs(current=>current.includes(file.path)?current:[...current,file.path]);setActivePath(file.path);const changed=[...ops].reverse().find(op=>op.type==="write"&&op.path===file.path);setEditor(changed&&changed.type==="write"?changed.content:file.content);setEditingFile(false);setMobileTab("editor");};
 const addAttachments=(list:FileList|null)=>{
  if(!list)return;
  const incoming=Array.from(list);
  const supported=(file:File)=>{
   const type=file.type.split(";")[0].toLowerCase(),extension=file.name.split(".").at(-1)?.toLowerCase()??"";
   return ["image/jpeg","image/png","image/webp","application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document","text/plain","text/markdown","text/csv"].includes(type)
    ||["jpg","jpeg","png","webp","pdf","docx","txt","md","markdown","csv"].includes(extension);
  };
  const unsupported=incoming.find(file=>!supported(file));
  if(unsupported){setNotice(unsupported.name+" is not supported for vision analysis. Attach a JPEG, PNG, WebP, PDF, DOCX, TXT, Markdown or CSV file.");return;}
  const next=[...attachments,...incoming];
  if(next.length>3){setNotice("Attach up to three files per coding task.");return;}
  const large=next.find(file=>file.size>10*1024*1024);
  if(large){setNotice(large.name+" exceeds the 10 MB file limit.");return;}
  setAttachments(next);setNotice("");
 };

 return <main className="code-workspace flex h-[100svh] min-h-0 w-full flex-row overflow-hidden" data-theme={theme}>
  <TutorWorkspaceSidebar
   mode="code"
   expanded={sidebarOpen}
   items={historyItems.map(item=>({id:item.id,title:item.title,meta:[item.projectRoot,item.status].filter(Boolean).join(" · ")}))}
   historyLoading={historyLoading}
   historyError={historyError}
   onRetryHistory={()=>void refreshTaskHistory()}
   selectedId={activeTaskId}
   onToggle={toggleSidebar}
   onModeChange={mode=>{
    if(mode==="code")return;
    if(runnerSession)void localRunnerRequest("/session/close",{sessionId:runnerSession}).catch(()=>{});
    onNavigate(mode);
   }}
   onNew={startNewTask}
   onSelect={id=>void loadTaskHistory(id)}
   onDelete={id=>setConfirmDeleteTaskId(id)}
   onSettings={()=>setSettingsOpen(true)}
  />
  <div className="code-workspace-content flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
  <header className="code-mobile-topbar">
   <button type="button" onClick={()=>setSidebarOpen(true)} className="code-mobile-sidebar-trigger" aria-label="Open Tutor X navigation" title="Open Tutor X navigation"><Menu size={17}/></button>
   <div className="min-w-0"><strong>Tutor X</strong><span>{activeTaskTitle||"Coding workspace"}</span></div>
  </header>
  <div ref={layoutRef} data-preview-open={previewPaneOpen} data-workspace-view={workspaceView} data-mobile-tab={mobileTab} className="code-layout min-h-0 flex-1">
  {previewPaneOpen&&<div className="code-workspace-modebar" role="toolbar" aria-label="Workspace view">
   <div className="code-workspace-mode-tabs" role="tablist" aria-label="Workspace views">
    <button type="button" role="tab" aria-selected={workspaceView==="code"} onClick={()=>{setWorkspaceView("code");setMobileTab("files");}}><Code2 size={15}/><span>Code</span></button>
    <button type="button" role="tab" aria-selected={workspaceView==="terminal"} onClick={()=>{setWorkspaceView("terminal");setMobileTab("editor");}}><TerminalSquare size={15}/><span>Terminal</span></button>
    <button type="button" role="tab" aria-selected={workspaceView==="preview"} onClick={()=>{setWorkspaceView("preview");setMobileTab("editor");}}><Globe2 size={15}/><span>Preview</span></button>
   </div>
   <div className="code-workspace-mode-actions">
    {workspaceView==="preview"&&previewUrl&&<>
     <button type="button" onClick={()=>{if(previewFrame.current)previewFrame.current.src=previewUrl+"?t="+Date.now();}} className="code-workspace-mode-action" title="Reload preview" aria-label="Reload preview"><RefreshCw size={14}/></button>
     <a href={previewUrl} target="_blank" rel="noreferrer" className="code-workspace-mode-action" title="Open preview in a new tab" aria-label="Open preview in a new tab"><ExternalLink size={14}/></a>
    </>}
    <button type="button" onClick={()=>setMobileTab("agent")} className="code-workspace-chat-switch" title="Back to AI chat"><MessageSquare size={14}/><span>Chat</span></button>
   </div>
  </div>}
   <div className={"code-workspace-code-view "+(workspaceView==="code"?"is-active":"is-inactive")}>
  <aside className="code-explorer min-h-0 flex-col border-r">
    <div className="code-panel-heading flex h-11 items-center justify-between px-3"><span className="flex items-center gap-2"><FolderGlyph open/>Explorer</span><button type="button" onClick={()=>void refresh()} disabled={!folder||scanning} className="code-small-icon" title="Refresh" aria-label="Refresh files">{scanning?<LoaderCircle size={13} className="animate-spin"/>:<RefreshCw size={13}/>}</button></div>
    <div className="code-explorer-switch px-2 pb-2"><div className="grid grid-cols-2 rounded-lg bg-[var(--code-panel-soft)] p-1"><button onClick={()=>setSideTab("files")} aria-pressed={sideTab==="files"}>Files</button><button onClick={()=>setSideTab("changes")} aria-pressed={sideTab==="changes"}>Changes {ops.length>0&&<span>{ops.length}</span>}</button></div></div>
    {sideTab==="files"?<>
     <div className="px-2 pb-2"><div className="code-filter"><Search size={13}/><input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Filter files"/></div></div>
     <div className="code-file-list min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      {folder&&<div className="code-project-tree-root" title={"Selected project root: "+folder}><FolderGlyph open/><span className="min-w-0 flex-1 truncate">{folder}</span><span className="code-project-tree-root-tag">ROOT</span></div>}
      {!folder?<div className="code-empty-state"><FolderOpen size={24}/><p>Open a project folder</p><span>Choose the folder Tutor X is allowed to change.</span><button onClick={openFolder} className="code-primary-button mt-3">Select folder</button></div>:fileTree.length?<FileTreeRows entries={fileTree} collapsed={collapsedFolders} activePath={activePath} changedPaths={changedPaths} onToggle={toggleFolder} onOpenFile={openTreeFile}/>:<p className="px-2 py-5 text-xs text-[var(--code-muted)]">{filter?"No matching files or folders.":"No supported text files found."}</p>}
     </div>
    </>:sideTab==="changes"?<div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">{!ops.length?<p className="px-3 py-5 text-xs text-[var(--code-muted)]">No staged changes.</p>:ops.map(op=><button key={op.type+op.path} onClick={()=>{if(op.type==="write"){setOpenTabs(current=>current.includes(op.path)?current:[...current,op.path]);setActivePath(op.path);setEditor(op.content);setEditingFile(false);setMobileTab("editor");}}} className="code-change-row w-full text-left">{op.type==="delete"?<Trash2 size={14} className="text-rose-300"/>:op.type==="mkdir"?<FolderPlus size={14}/>:<FileGlyph path={op.path}/>}<span className="min-w-0 flex-1 truncate">{op.path}</span><span className="code-change-kind">{(op.type==="write"||op.type==="mkdir")&&op.saved?"saved":op.type}</span></button>)}</div>:<div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">{historyLoading?<p className="px-3 py-5 text-xs text-[var(--code-muted)]" role="status">Loading task history…</p>:historyError?<div className="code-empty-state" role="alert"><CircleAlert size={22}/><p>Task history is unavailable</p><span>{historyError}</span><button type="button" onClick={()=>void refreshTaskHistory()} className="code-primary-button mt-3">Retry</button></div>:!historyItems.length?<div className="code-empty-state"><History size={22}/><p>No saved coding tasks yet</p><span>Completed Tutor X tasks and file changes will appear here.</span></div>:historyItems.map(item=><div key={item.id} className="code-history-row flex items-center gap-1"><button type="button" onClick={()=>void loadTaskHistory(item.id)} className="min-w-0 flex-1 text-left"><span className="flex items-center gap-2"><History size={13}/><span className="min-w-0 flex-1 truncate">{item.title}</span></span><span className="mt-1 block truncate text-[10px] text-[var(--code-muted)]">{item.projectRoot} · {item.changeCount} change(s)</span><span className="mt-1 flex items-center justify-between text-[10px] text-[var(--code-muted)]"><span>{item.status}</span><span>{item.updatedAt?new Date(item.updatedAt).toLocaleString():"Saved"}</span></span></button><button type="button" onClick={()=>setConfirmDeleteTaskId(item.id)} disabled={deletingTaskId===item.id||busy} aria-label={"Delete "+item.title} title="Delete saved task" className="code-small-icon shrink-0 text-rose-300 disabled:opacity-40">{deletingTaskId===item.id?<LoaderCircle size={13} className="animate-spin"/>:<Trash2 size={13}/>}</button></div>)}</div>}
    <div className="border-t border-[var(--code-border)] p-3"><div className="flex items-center gap-2 text-[10px] text-[var(--code-muted)]"><ShieldCheck size={13}/>Folder-scoped access</div><p className="mt-1 text-[10px] leading-4 text-[var(--code-muted)]">Secrets, Git data, dependencies and generated files are excluded.</p></div>
   </aside>
   <div className="code-pane-resizer" data-pane="explorer" role="separator" aria-label="Resize file explorer" aria-orientation="vertical" aria-valuenow={explorerWidth} tabIndex={0} onPointerDown={event=>beginPaneResize("explorer",event)} onPointerMove={movePaneResize} onPointerUp={endPaneResize} onPointerCancel={endPaneResize} onKeyDown={event=>onPaneResizeKey("explorer",event)}><span/></div>
   <section className="code-editor-panel min-h-0 min-w-0 flex-col">
    <div className="code-editor-toolbar flex h-11 shrink-0 items-center justify-between gap-2 border-b px-3">
     <button type="button" onClick={()=>setMobileTab("files")} className="code-mobile-files-back" aria-label="Back to project files" title="Project files"><FolderOpen size={14}/></button>
     <div className="code-editor-breadcrumb min-w-0"><span className="code-editor-breadcrumb-root" title={folder||"Project root"}>{folder||"Project"}</span>{activePath&&<><ChevronRight size={12}/><span className="code-editor-breadcrumb-file" title={folder?folder+" / "+activePath:activePath}>{activePath.replaceAll("/","\\")}</span>{dirtyPaths.has(activePath)&&<span className="code-unsaved-dot" title="Unsaved changes"/>}</>}</div>
     {activePath?<div className="flex shrink-0 items-center gap-2">
      <span className="hidden text-[10px] text-[var(--code-muted)] sm:inline">{sizeText(new Blob([editor]).size)} · {Math.max(1,editor.split("\n").length)} lines</span>
      <button type="button" onClick={()=>void navigator.clipboard.writeText(editor).then(()=>setNotice("Copied "+activePath+"." )).catch(()=>setNotice("Clipboard access is unavailable."))} className="code-editor-action" title="Copy file"><Copy size={14}/><span className="hidden xl:inline">Copy</span></button>
      <button type="button" onClick={()=>setEditingFile(value=>!value)} className={"code-editor-action "+(editingFile?"is-active":"")} title={editingFile?"Stop editing":"Edit file"} aria-pressed={editingFile}><PenLine size={14}/><span className="hidden xl:inline">Edit</span></button>
      {editingFile&&<>
       <button type="button" onClick={()=>void saveWorkspaceFile(activePath,editor)} disabled={!dirtyPaths.has(activePath)||fileSaving} className="code-save-button">{fileSaving?<LoaderCircle size={13} className="animate-spin"/>:<Save size={13}/>}Save</button>
       <button type="button" onClick={()=>setAutoSave(value=>!value)} aria-pressed={autoSave} className={"code-autosave-button "+(autoSave?"is-active":"")} title="Automatically save edits after typing pauses"><CheckCircle2 size={13}/>Auto-save {autoSave?"On":"Off"}</button>
      </>}
     </div>:<span className="text-[10px] text-[var(--code-muted)]">Open a file from Explorer</span>}
    </div>
    <div className="code-editor-tabs" role="tablist" aria-label="Open files">
     {openTabs.map(path=><div key={path} className={"code-editor-tab "+(activePath===path?"is-active":"")} role="presentation">
      <button type="button" role="tab" aria-selected={activePath===path} onClick={()=>{if(autoSave&&activePath&&dirtyPaths.has(activePath))void saveWorkspaceFile(activePath,editor,false);const file=files.find(item=>item.path===path);const changed=[...ops].reverse().find(item=>item.type==="write"&&item.path===path);setActivePath(path);setEditor(changed&&changed.type==="write"?changed.content:file?.content??"");setMobileTab("editor");}}><FileGlyph path={path}/><span>{path.split("/").at(-1)}</span>{dirtyPaths.has(path)&&<i className="code-tab-dirty"/>}</button>
      <button type="button" className="code-tab-close" aria-label={"Close "+path} onClick={()=>{const index=openTabs.indexOf(path),next=openTabs.filter(item=>item!==path);setOpenTabs(next);if(activePath===path){const target=next[Math.max(0,Math.min(index-1,next.length-1))]??"";const file=files.find(item=>item.path===target);const changed=[...ops].reverse().find(item=>item.type==="write"&&item.path===target);setActivePath(target);setEditor(changed&&changed.type==="write"?changed.content:file?.content??"");setEditingFile(false);}}}><X size={11}/></button>
     </div>)}
     {!openTabs.length&&<span className="px-3 text-[10px] text-[var(--code-muted)]">Select a file to open an editor tab.</span>}
    </div>
    {activePath?<EditorSurface key={activePath} path={activePath} content={editor} editing={editingFile} onChange={value=>{setEditor(value);setFiles(current=>current.map(file=>file.path===activePath?{...file,content:value,size:new Blob([value]).size}:file));setOps(current=>mergeOps(current,[{type:"write",path:activePath,content:value,created:!files.some(file=>file.path===activePath)}]));setDirtyPaths(current=>new Set(current).add(activePath));}}/>:<div className="code-empty-state m-auto max-w-xs"><Code2 size={28}/><p>{folder?"Select a file to preview it":"Your editor is ready"}</p><span>{folder?"Open several files from Explorer; each opens in its own tab. Edit using the pencil, then Save or enable Auto-save.":"Open a folder to get started."}</span></div>}
    {notice&&<div className="code-notice mx-3 mb-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11px] leading-5"><CircleAlert size={14} className="mt-0.5 shrink-0"/><span>{notice}</span><button onClick={()=>setNotice("")} className="ml-auto"><X size={13}/></button></div>}
   

</section>
   </div>
  <section className={"code-workspace-single-view code-workspace-terminal-view "+(workspaceView==="terminal"?"is-active":"is-inactive")} aria-label="Terminal">
   <div className="code-single-view-heading">
    <div><strong>Terminal</strong><span>{runnerConnected?"Device runner connected":"Connect the local device runner to run project commands."}</span></div>
    <button type="button" onClick={()=>void connectRunner()} disabled={runnerBusy} className="code-runner-action">{runnerBusy?<LoaderCircle size={13} className="animate-spin"/>:<TerminalSquare size={13}/>}Connect</button>
   </div>
   <div className="code-single-view-actions">
    <button type="button" onClick={()=>void runWorkspaceChecks(virtualChanges(files,ops))} disabled={!folder||runnerBusy} className="code-runner-action"><FlaskConical size={13}/>Run checks</button>
    <button type="button" onClick={()=>void startPreview()} disabled={!folder||runnerBusy} className="code-runner-action"><Play size={13}/>Start preview</button>
   </div>
   {runnerNotice&&<p className="code-runner-status">{runnerNotice}</p>}
   {testResults.length>0&&<div className="code-test-results">{testResults.map(result=><div key={result.script} className="flex items-center justify-between gap-2"><span>{result.script}</span><span className={result.ok?"code-test-pass":"code-test-fail"}>{result.ok?"Passed":"Failed"}</span></div>)}</div>}
   <pre className="code-terminal-output">{runnerLogs.length?runnerLogs.join("\n"):"Terminal output will appear here after the first test or preview."}</pre>
  </section>
  <section className={"code-workspace-single-view code-workspace-preview-view "+(workspaceView==="preview"?"is-active":"is-inactive")} aria-label="Website preview">
   {previewUrl?<iframe ref={previewFrame} title="Tutor X live website preview" src={previewUrl} referrerPolicy="origin" className="code-preview-frame" sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-modals"/>:
    <div className="code-preview-empty"><Globe2 size={30}/><h3>Live preview</h3><p>{folder?"Start the selected project to view the real website here.":"Select a project folder, then start its preview."}</p><button type="button" onClick={()=>void startPreview()} disabled={!folder||runnerBusy} className="code-primary-button">{runnerBusy?<LoaderCircle size={13} className="animate-spin"/>:<Play size={13}/>}Start preview</button></div>}
   {runnerNotice&&<p className="code-preview-status">{runnerNotice}</p>}
  </section>
   <aside className="code-agent-panel min-h-0 flex-col border-l">
        <div ref={agentFeedRef} onScroll={event=>{const el=event.currentTarget;agentFeedPinned.current=busy||el.scrollHeight-el.scrollTop-el.clientHeight<88;}} className="code-agent-feed min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
     
     {!messages.length&&<div className="code-agent-welcome"><div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-400/10 text-violet-200"><BrainCircuit size={20}/></div><h2 className="text-base font-semibold">What should we build?</h2><p className="mt-2 text-xs leading-5 text-[var(--code-muted)]">Tutor X can inspect your selected project, plan work, create and edit files, and stage deletions. Review changes, preview every supported file, and verify your work before applying it to your folder.</p><div className="mt-4 space-y-2">{["Inspect this project and explain its architecture.","Find and fix a bug in this codebase.","Build a responsive settings page with accessible controls."].map(example=><button key={example} onClick={()=>setTask(example)} className="code-prompt-suggestion">{example}</button>)}</div></div>}
     {messages.map(message=><div key={message.id} className={"code-agent-message "+(message.role==="user"?"is-user":"is-agent")+(busy&&message.role==="assistant"?" is-streaming":"")} aria-busy={busy&&message.role==="assistant"}><div className="code-agent-markdown min-w-0 flex-1 break-words text-xs leading-5">{message.content?<TutorMarkdown content={message.content} isStreaming={busy&&message.role==="assistant"} sources={message.role==="assistant"?sources:undefined}/>:busy&&message.role==="assistant"?"Working through your project…":""}</div></div>)}
     {steps.length>0&&<div className="code-agent-steps"><button onClick={()=>setExpanded(value=>!value)} className="flex w-full items-center justify-between gap-2 text-left text-xs"><span className="flex items-center gap-2">{busy?<LoaderCircle size={13} className="animate-spin text-violet-300"/>:steps.some(step=>step.status==="error")?<CircleAlert size={13} className="text-rose-300"/>:<CheckCircle2 size={13} className="text-emerald-300"/>}{busy?"Working through the task":steps.some(step=>step.status==="error")?"Task needs attention":"Task activity"}</span><span className="text-[10px] text-[var(--code-muted)]">{steps.filter(step=>step.status==="complete").length}/{steps.length} complete</span>{expanded?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</button>{expanded&&<><div className="code-agent-progress" role="progressbar" aria-label="Task progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}><div><span>{steps.some(step=>step.status==="error")?"Needs attention":busy?"Working":completedStepCount===steps.length?"Complete":"Paused"}</span><span>{completedStepCount}/{steps.length} steps</span></div><span className="code-agent-progress-track"><i style={{width:progressPercent+"%"}}/></span></div><ol className="mt-3 space-y-2 border-l border-[var(--code-border)] pl-3">{steps.map(step=><li key={step.id} className="text-[11px]"><span className="flex items-center gap-1.5"><span className={step.status==="error"?"text-rose-300":step.status==="complete"?"text-emerald-300":"text-violet-300"}>{step.status==="error"?<CircleAlert size={12}/>:step.status==="complete"?<Check size={12}/>:<LoaderCircle size={12} className="animate-spin"/>}</span><span className={step.status==="active"?"text-[var(--code-text)]":step.status==="error"?"text-rose-200":"text-[var(--code-muted)]"}>{step.kind==="tool"?<TerminalSquare size={12} className="mr-1 inline"/>:step.kind==="thinking"?<BrainCircuit size={12} className="mr-1 inline"/>:step.kind==="searching"?<Globe2 size={12} className="mr-1 inline"/>:<Sparkles size={12} className="mr-1 inline"/>}{step.label}</span><span className="ml-auto text-[9px] text-[var(--code-muted)]">{step.status==="error"?"Failed":step.status==="complete"?"Done":"In progress"}</span></span>{step.detail&&<span className="mt-1 block pl-5 text-[10px] leading-4 text-[var(--code-muted)]">{step.detail}</span>}</li>)}</ol></>}</div>}
     {sources.length>0&&<div className="code-agent-sources"><p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--code-muted)]">References</p>{sources.map((source,sourceIndex)=><a key={source.url} href={source.url} target="_blank" rel="noreferrer" aria-label={"Reference "+(sourceIndex+1)+": "+source.title}><span>{sourceIndex+1}</span><span className="min-w-0"><b>{source.title}</b><small>{source.domain}</small></span></a>)}</div>}
     {ops.length>0&&<div className="code-review-card"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">Approval required · Review changes</span><button onClick={()=>setReviewOpen(value=>!value)} className="text-[10px] text-violet-300">{reviewOpen?"Hide":"Preview"}</button></div><p className="mt-1 text-[10px] leading-4 text-[var(--code-muted)]">{permissionMode==="ask"?"Nothing is written until you approve Apply.":permissionMode==="full"?"File changes and file deletions are applied after verification, only inside this selected folder.":"Created and updated files are auto-saved after verification; deletions stay in Changes for review."}</p><div className="mt-2 flex flex-wrap gap-2 text-[10px] text-[var(--code-muted)]">{Object.entries(summary).map(([kind,count])=><span key={kind}>{count} {kind}</span>)}</div>{reviewOpen&&<div className="mt-2 max-h-44 space-y-1 overflow-y-auto">{ops.map(op=><button type="button" key={op.type+op.path} onClick={()=>{if(op.type==="write"){setOpenTabs(current=>current.includes(op.path)?current:[...current,op.path]);setActivePath(op.path);setEditor(op.content);setEditingFile(false);setMobileTab("editor");}}} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[10px] text-[var(--code-muted)] hover:bg-[var(--code-panel-soft)]">{op.type==="delete"?<Trash2 size={12} className="text-rose-300"/>:op.type==="mkdir"?<FolderPlus size={12}/>:<FileGlyph path={op.path}/>}<span className="min-w-0 flex-1 truncate">{op.path}</span><span className="shrink-0">{(op.type==="write"||op.type==="mkdir")&&op.saved?"saved":op.type}</span></button>)}</div>}{hasPendingApply&&<div className="mt-3 flex gap-2"><button disabled={applying||busy} onClick={()=>void discardStagedChanges()} className="code-secondary-button flex-1">{ops.some(op=>op.type==="delete")?"Keep existing files":"Discard pending changes"}</button><button disabled={applying||busy||!folder} onClick={()=>void apply()} className="code-apply-button flex-1">{applying?<LoaderCircle size={13} className="animate-spin"/>:<Check size={13}/>}{ops.some(op=>op.type==="delete")?"Approve deletion":"Apply remaining changes"}</button></div>}{!hasPendingApply&&<p className="mt-3 text-[10px] text-emerald-400">Generated files and folders saved to your selected project.</p>}</div>}

    </div>
    <div className="code-composer">
     <div className="code-composer-shell">
      <div className={"code-project-location "+(folderPermissionRequired?"is-locked":!folder?"is-empty":"")} title={folderPermissionRequired?"Saved project root — restore folder access to continue":folder?"Selected project root: "+folder+". Browsers do not expose the original operating-system absolute path.":"Choose a project folder to begin."}>
       <span className="code-project-location-icon"><FolderOpen size={13}/></span>
       <span className="code-project-location-label">{folderPermissionRequired?"RESTORE ACCESS":"PROJECT ROOT"}</span>
       <code title={folder||"No project folder selected"}>{folder?folder.replaceAll("\\","/").replace(/\/$/,"")+"/":"Select a project folder"}</code>
       <span className="code-project-location-state">{folderPermissionRequired?"Access needed":folder?"Device path hidden":"Not selected"}</span>
      </div>
      {attachments.length>0&&<div className="code-upload-previews">{attachments.map((file,i)=><WorkspaceAttachment key={file.name+i} file={file} onRemove={()=>setAttachments(current=>current.filter((_,index)=>index!==i))}/>)}</div>}
      {recording&&<div className="code-composer-recording"><span/>Listening — words will appear in the task box. Press the microphone to finish.</div>}
      {transcribing&&<div className="code-composer-recording is-transcribing"><LoaderCircle size={13} className="animate-spin"/>Transcribing voice input…</div>}
      <textarea ref={taskInputRef} value={task} onChange={event=>setTask(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void send();}}} placeholder={folder?"Ask Tutor X to inspect, build, or change this project…":"Choose a project folder to get started…"} aria-label="Coding task prompt" aria-describedby="code-composer-input-hint" enterKeyHint="send" autoComplete="off" autoCorrect="on" spellCheck rows={1} className="code-task-input"/>
      <div className="code-composer-input-hint" id="code-composer-input-hint">Enter to send · Shift + Enter for a new line</div>
      <div className="code-composer-toolbar">
       <div className="code-composer-controls flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <input ref={uploadRef} type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,.txt,.md,.markdown,.csv" className="hidden" onChange={e=>{addAttachments(e.target.files);e.target.value="";}}/>
        <button type="button" onClick={onLocationClick} disabled={scanning||busy} aria-pressed={Boolean(folder&&!folderPermissionRequired)} data-folder-state={folderPermissionRequired?"restore":folder?"selected":"idle"} className={"code-composer-tool code-folder-picker "+(folder&&!folderPermissionRequired?"is-active":folderPermissionRequired?"is-restore":"")} title={folderPermissionRequired?"Restore saved project folder access":folder?"Selected: "+folder+" · Click to change folder":"Choose project folder"} aria-label={folderPermissionRequired?"Restore saved project folder access":folder?"Change selected project folder":"Choose project folder"}><FolderOpen size={15}/></button>
        <button type="button" onClick={()=>uploadRef.current?.click()} disabled={busy} aria-pressed={attachments.length>0} data-upload-state={attachments.length>0?"selected":"idle"} className={"code-composer-tool code-vision-upload "+(attachments.length>0?"is-active":"")} title={attachments.length?attachments.length+" attachment(s) ready for vision analysis":"Attach images and documents for AI vision analysis"} aria-label={attachments.length?attachments.length+" attachments selected for AI vision analysis":"Attach images and documents for AI vision analysis"}><Paperclip size={15}/>{attachments.length>0&&<span className="code-upload-count">{attachments.length}</span>}</button>
        <button type="button" onClick={()=>void voiceInput()} disabled={transcribing||busy} className={"code-composer-tool "+(recording?"is-recording":"")} title={recording?"Stop voice input":"Voice input"} aria-label={recording?"Stop voice input":"Voice input"}>{recording?<MicOff size={15}/>:transcribing?<LoaderCircle size={14} className="animate-spin"/>:<Mic size={15}/>}</button>
        <label className="code-composer-effort code-composer-effort--reasoning" title="Reasoning effort"><SlidersHorizontal size={14}/><span>Effort</span><select value={effort} onChange={event=>setEffort(event.target.value as "low"|"medium"|"high")} aria-label="Reasoning effort"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
        <label className="code-composer-effort code-composer-effort--access" title="Project permissions: Full applies file deletions after verification inside the selected folder; Restricted auto-saves writes but stages deletions; Ask waits for your Apply action."><ShieldCheck size={14}/><span>Access</span><select value={permissionMode} onChange={event=>setPermissionMode(event.target.value as "full"|"restricted"|"ask")} aria-label="Project access mode"><option value="restricted">Restricted</option><option value="full">Full</option><option value="ask">Ask</option></select></label>
       </div>
       <div className="code-composer-actions">
        <button type="button" onClick={()=>{const next=!previewPaneOpen;setPreviewPaneOpen(next);if(next){setWorkspaceView("preview");setMobileTab("editor");}else setMobileTab("agent");}} className="code-view-toggle" title={previewPaneOpen?"Hide workspace preview":"Open workspace preview"} aria-label={previewPaneOpen?"Hide workspace preview":"Open workspace preview"} aria-pressed={previewPaneOpen}><Eye size={17}/></button>
       <button type="button" disabled={!task.trim()||busy||!folder||folderPermissionRequired} onClick={()=>void send()} className="code-send-button" aria-label="Send coding task" title={folderPermissionRequired?"Restore project folder access":!folder?"Choose a project folder":busy?"Task is running":"Send coding task"}>{busy?<LoaderCircle size={16} className="animate-spin"/>:<ArrowUp size={17}/>}</button>
       </div>
      </div>
     </div>
    </div>
   </aside>
    <div className="code-pane-resizer" data-pane="agent" role="separator" aria-label="Resize agent chat" aria-orientation="vertical" aria-valuenow={agentWidth} tabIndex={0} onPointerDown={event=>beginPaneResize("agent",event)} onPointerMove={movePaneResize} onPointerUp={endPaneResize} onPointerCancel={endPaneResize} onKeyDown={event=>onPaneResizeKey("agent",event)}><span/></div>
  </div>

  {confirmDeleteTaskId&&<div className="code-dialog-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget&&!deletingTaskId)setConfirmDeleteTaskId("");}}>
   <section role="alertdialog" aria-modal="true" aria-labelledby="code-delete-title" className="code-dialog">
    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-rose-400/10 text-rose-300"><Trash2 size={18}/></div>
    <h2 id="code-delete-title" className="text-sm font-semibold">Delete saved task?</h2>
    <p className="mt-1 text-xs leading-5 text-[var(--code-muted)]">{historyItems.find(item=>item.id===confirmDeleteTaskId)?.title??"This Tutor X task"} and its saved history will be permanently deleted. Files in your selected folder will not be changed.</p>
    <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setConfirmDeleteTaskId("")} disabled={!!deletingTaskId} className="code-dialog-secondary">Cancel</button><button type="button" onClick={()=>void deleteTaskHistory(confirmDeleteTaskId)} disabled={!!deletingTaskId} className="code-dialog-danger">{deletingTaskId?<LoaderCircle size={13} className="animate-spin"/>:<Trash2 size={13}/>} Delete task</button></div>
   </section>
  </div>}
  {settingsOpen&&<TutorSettingsDialog theme={theme} onChangeTheme={onChangeTheme} onClose={()=>setSettingsOpen(false)}/>}

 </div>
 </main>;
}
