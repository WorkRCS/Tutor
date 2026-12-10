"use client";
import {memo,useCallback,useEffect,useRef,useState,useSyncExternalStore,type KeyboardEvent as ReactKeyboardEvent} from "react";
import Image from "next/image";
import {ArrowUp,AudioLines,BookOpen,BrainCircuit,Check,CheckCircle2,ChevronDown,ChevronRight,ChevronUp,FileSearch,FileText,Globe2,Menu,MessageSquarePlus,PenLine,RefreshCw,Save,Search,Settings2,Sparkles,Trash2,X,LoaderCircle,Copy,Square,ThumbsUp,ThumbsDown,Download,Mic,MicOff,PanelLeftClose,PanelLeftOpen,VenetianMask,AppWindow,Monitor,Sun,Moon,AlignJustify,Accessibility,Code2} from "lucide-react";
import LiveVoice from "@/components/live-voice";
import CodeWorkspace from "@/components/code-workspace";
import TutorMarkdown from "@/components/tutor-markdown";
import ComposerActionMenus from "@/components/composer-action-menus";
import ComposerActiveModes from "@/components/composer-active-modes";
import type {ChatMessage,ChatSource} from "@/lib/types";
type HistoryItem={id:string;title:string;updatedAt?:string};
type UiMessage=ChatMessage&{pending?:boolean;stopped?:boolean;imageProgress?:{percent:number;stage:string;width?:number;height?:number;aspectRatio?:string}};
type Activity={label:string;status:string;kind?:string;detail?:string;id?:string};
type ThemePreference="system"|"light"|"dark";
type WorkspaceMode="chat"|"code";
const WORKSPACE_MODE_KEY="tutor:workspace-mode";
const WORKSPACE_MODE_EVENT="tutor:workspace-mode-change";
function getWorkspaceModeSnapshot():WorkspaceMode{
 if(typeof window==="undefined")return "chat";
 try{return localStorage.getItem(WORKSPACE_MODE_KEY)==="code"?"code":"chat";}catch{return "chat";}
}
function subscribeWorkspaceMode(listener:()=>void){
 if(typeof window==="undefined")return ()=>{};
 window.addEventListener("storage",listener);
 window.addEventListener(WORKSPACE_MODE_EVENT,listener);
 return ()=>{window.removeEventListener("storage",listener);window.removeEventListener(WORKSPACE_MODE_EVENT,listener);};
}
type InstallPromptEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:"accepted"|"dismissed"}>};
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

const suggestions=[
  {title:"Explain a complex topic",prompt:"Explain a complex topic in simple terms."},
  {title:"Explore something new",prompt:"Find something interesting happening in technology today."},
  {title:"Help me build something",prompt:"Help me plan a small web application."}
];
function isImageGenerationPrompt(prompt:string){
  const value=prompt.trim();
  if(/(?:generate|create|make|draw|design|edit|modify|transform|illustrate)\b[\s\S]{0,120}\b(?:image|picture|photo|illustration|artwork|poster|thumbnail|avatar|profile picture|logo|wallpaper|banner|cover)\b/i.test(value))return true;
  if(/(?:draw|sketch|paint)\s+(?:me\s+)?(?:a|an|the)\s+\w+/i.test(value))return true;
  return /(?:ছবি|ইমেজ|পোস্টার|থাম্বনেইল|অ্যাভাটার|প্রোফাইল ছবি|ব্যানার).{0,70}(?:তৈরি|বানাও|আঁকো|জেনারেট|এডিট|পরিবর্তন|ডিজাইন)|(?:তৈরি|বানাও|আঁকো|জেনারেট|এডিট|ডিজাইন).{0,70}(?:ছবি|ইমেজ|পোস্টার|থাম্বনেইল|অ্যাভাটার|ব্যানার)/i.test(value);
}
function sizeLabel(size:number){return size<1048576?Math.max(1,Math.round(size/1024))+" KB":(size/1048576).toFixed(1)+" MB";}
function ActivityGlyph({kind,complete=false}:{kind?:string;complete?:boolean}){
  if(complete)return <CheckCircle2 size={15} className="shrink-0 text-emerald-400"/>;
  const props={size:15,className:"shrink-0 text-sky-300"};
  switch(kind){
    case "context":return <BookOpen {...props}/>;
    case "analysing":return <FileSearch {...props}/>;
    case "searching":case "researching":return <Search {...props}/>;
    case "reading":case "reviewing":return <BookOpen {...props}/>;
    case "crawling":return <Globe2 {...props}/>;
    case "thinking":return <BrainCircuit {...props}/>;
    case "writing":return <PenLine {...props}/>;
    case "saving":return <Save {...props}/>;
    case "switching":return <RefreshCw {...props}/>;
    default:return <Sparkles {...props}/>;
  }
}
const WorkFeed=memo(function WorkFeed({activity,steps,open,onToggle,compact=false}:{activity:Activity|null;steps:Activity[];open:boolean;onToggle:()=>void;compact?:boolean}){
  const current=activity??steps.at(-1)??null;
  if(!current)return null;
  if(compact)return <div className="tutor-workfeed-compact my-2 flex items-center gap-2 text-[11px] text-neutral-500" role="status" aria-live="polite"><LoaderCircle size={13} className="animate-spin text-sky-300"/><span>{current.label||"Writing response"}</span></div>;
  return <div className="tutor-workflow my-2 w-full max-w-lg overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025]" role="status" aria-live="polite">
    <button onClick={onToggle} className="flex w-full items-center gap-3 px-3 py-3 text-left" aria-expanded={open}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-300/10"><ActivityGlyph kind={current.kind}/></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-neutral-200">{current.label||"Working on your request"}</span>
        <span className="mt-0.5 block truncate text-[10px] text-neutral-500">{current.detail||"Working through the task"}</span>
      </span>
      <span className="shrink-0 text-[10px] tabular-nums text-neutral-500">{steps.length} {steps.length===1?"step":"steps"}</span>
      {open?<ChevronUp size={14} className="shrink-0 text-neutral-500"/>:<ChevronDown size={14} className="shrink-0 text-neutral-500"/>}
    </button>
    {open&&<ol className="space-y-0 border-t border-white/[0.07] px-3 py-2.5">
      {steps.map((step,index)=><li key={step.id??step.label+"-"+index} className="flex min-w-0 items-start gap-3 py-2">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.045]">{step.status==="complete"?<ActivityGlyph kind={step.kind} complete/>:<ActivityGlyph kind={step.kind}/>}</span>
        <span className="min-w-0 flex-1">
          <span className={"block text-xs "+(step.status==="active"?"font-medium text-neutral-200":"text-neutral-500")}>{step.label}</span>
          {step.detail&&<span className="mt-0.5 block break-words text-[10px] leading-4 text-neutral-500">{step.detail}</span>}
        </span>
        {step.status==="active"&&<LoaderCircle size={13} className="mt-1 shrink-0 animate-spin text-sky-300"/>}
      </li>)}
    </ol>}
  </div>;
});
const FilePreview=memo(function FilePreview({file,onRemove,uploading}:{file:File;onRemove:()=>void;uploading:boolean}){
  const [preview,setPreview]=useState("");
  useEffect(()=>{
    if(!file.type.startsWith("image/"))return;
    const url=URL.createObjectURL(file);
    const image=new window.Image();
    image.onload=()=>setPreview(url);
    image.onerror=()=>URL.revokeObjectURL(url);
    image.src=url;
    return()=>URL.revokeObjectURL(url);
  },[file]);
  return <div className="tutor-file-preview group relative flex h-16 min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-white/10 bg-[#20242c] p-2 text-xs text-neutral-300">
    {preview?<Image src={preview} alt={file.name} width={48} height={48} unoptimized className="h-12 w-12 shrink-0 rounded-lg object-cover"/>:<div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white/[0.06]"><FileText size={19}/></div>}
    <div className="min-w-0 flex-1"><p className="max-w-44 truncate font-medium">{file.name}</p><p className="mt-1 text-[10px] text-neutral-500">{sizeLabel(file.size)} · {uploading?"Uploading / analysing…":"Ready to upload"}</p></div>{uploading&&<LoaderCircle size={15} className="shrink-0 animate-spin text-sky-200"/>}
    <button onClick={onRemove} disabled={uploading} className="rounded-full p-1.5 text-neutral-500 hover:bg-white/10 hover:text-white disabled:opacity-30" aria-label={"Remove "+file.name}><X size={14}/></button>
  </div>;
});
const SourceList=memo(function SourceList({sources}:{sources:ChatSource[]}){
  if(!sources?.length)return null;
  return <div className="tutor-source-list my-4 rounded-2xl border border-white/10 bg-white/[0.025] p-3">
    <div className="mb-2 flex items-center gap-2 text-xs font-medium text-neutral-300"><Globe2 size={14}/> Sources</div>
    <div className="grid gap-2 sm:grid-cols-2">
      {sources.map(source=><a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="tutor-source-card flex min-w-0 items-center gap-2 rounded-xl border border-white/[0.07] bg-black/20 p-2.5 transition hover:bg-white/[0.06]">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-neutral-300"><Globe2 size={15}/></div>
        <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-neutral-200">{source.title}</p><p className="truncate text-[11px] text-neutral-500">{source.domain}</p></div>
        {source.status==="read"?<Check size={14} className="shrink-0 text-emerald-400"/>:source.status==="error"?<X size={14} className="shrink-0 text-red-400"/>:<span className="h-3 w-3 shrink-0 animate-spin rounded-full border border-neutral-600 border-t-white"/>}
      </a>)}
    </div>
  </div>;
});
type MessageItemProps={
  item:UiMessage;
  isLast:boolean;
  feedbackValue?:"up"|"down";
  exporting:boolean;
  imageGenerating:boolean;
  imageProgress:number;
  imageAspect:string;
  activity:Activity|null;
  activitySteps:Activity[];
  activityOpen:boolean;
  onToggleActivity:()=>void;
  onCopy:(content:string)=>void;
  onEditUser:(message:UiMessage)=>void;
  onFeedback:(messageId:string,rating:"up"|"down")=>void;
  onDownloadMessage:(messageId:string)=>void;
  onEditImage:(image:{url?:string;dataUrl?:string})=>void;
  onDownloadImage:(image:{url?:string;dataUrl?:string;filename?:string})=>void;
};
const EMPTY_STEPS:Activity[]=[];
const MessageItem=memo(function MessageItem({
  item,isLast,feedbackValue,exporting,imageGenerating,imageProgress,imageAspect,
  activity,activitySteps,activityOpen,onToggleActivity,onCopy,onEditUser,
  onFeedback,onDownloadMessage,onEditImage,onDownloadImage
}:MessageItemProps){
  return <article className={"tutor-message group "+(item.role==="user"?"tutor-message-user flex justify-end":"tutor-message-assistant flex justify-start")}>
    <div className={"min-w-0 "+(item.role==="user"?"flex max-w-[88%] flex-col items-end sm:max-w-[82%]":"w-full max-w-full")}>
      {item.role==="assistant"?<div id={"message-export-"+item.id} className="tutor-export-surface">
        {item.pending&&imageGenerating&&<div className="tutor-image-skeleton my-4 overflow-hidden rounded-2xl border border-white/10" style={{aspectRatio:imageAspect}} role="status" aria-label="Creating your image"><div className="tutor-image-skeleton-shimmer absolute inset-0"/><span className="absolute right-3 top-3 rounded-lg border border-white/15 bg-black/50 px-2 py-1 text-xs font-semibold tabular-nums text-white">{imageProgress}%</span><div className="tutor-image-skeleton-meta absolute inset-x-0 bottom-0 flex flex-col gap-3 px-3 pb-3 pt-10 text-xs text-neutral-200"><span className="inline-flex items-center gap-2"><LoaderCircle size={14} className="animate-spin"/> {activity?.label||"Creating your image…"}</span><span className="block h-1.5 overflow-hidden rounded-full bg-white/15"><span className="block h-full rounded-full bg-sky-300 transition-[width] duration-300" style={{width:imageProgress+"%"}}/></span></div></div>}
        {item.pending&&!imageGenerating&&<WorkFeed activity={activity} steps={activitySteps} open={activityOpen} onToggle={onToggleActivity} compact={!!item.content}/>}
        {item.content&&<div className="tutor-assistant-response message-content text-sm leading-7"><TutorMarkdown content={item.content} isStreaming={!!item.pending}/></div>}
        {item.images?.map(image=><div key={image.id} className="tutor-generated-image my-4 w-full min-w-0 max-w-3xl overflow-hidden rounded-2xl border border-white/10">
          <div className="relative"><Image src={image.url||image.dataUrl||""} alt={image.prompt} width={image.width} height={image.height} sizes="(max-width: 768px) 100vw, 768px" loading={isLast?"eager":"lazy"} unoptimized className="block h-auto max-h-[72svh] w-full object-contain"/></div>
          <div className="flex items-center justify-between gap-3 border-t border-white/10 px-3 py-2.5"><span className="min-w-0 truncate text-[11px] text-neutral-400">{image.width} × {image.height}</span><div className="flex shrink-0 items-center gap-1"><button onClick={()=>onEditImage(image)} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-neutral-300 hover:bg-white/10"><PenLine size={14}/> Edit</button><button onClick={()=>onDownloadImage(image)} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-neutral-300 hover:bg-white/10"><Download size={14}/> Download</button></div></div>
        </div>)}
        {item.sources&&<SourceList sources={item.sources}/>}
      </div>:<div className="tutor-user-bubble w-full rounded-3xl bg-[#242424] px-4 py-3.5">
        {item.attachments&&item.attachments.length>0&&<div className="mb-3 flex flex-wrap gap-2">{item.attachments.map(file=><div key={file.name} className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs"><FileText size={15}/><span className="max-w-40 truncate">{file.name}</span></div>)}</div>}
        {item.content&&<div className="message-content whitespace-pre-wrap text-sm leading-7 text-neutral-100">{item.content}</div>}
      </div>}
      {item.role==="user"&&item.content&&!item.pending&&<div className="mt-1 flex items-center justify-end gap-1 opacity-80 transition">
        <button type="button" onClick={()=>onCopy(item.content)} className="tutor-icon-button inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] text-neutral-500 transition hover:bg-white/[0.06] hover:text-neutral-200" aria-label="Copy your message" title="Copy message"><Copy size={12}/> Copy</button>
        {!item.attachments?.length&&!isImageGenerationPrompt(item.content)&&<button type="button" onClick={()=>onEditUser(item)} className="tutor-icon-button inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] text-neutral-500 transition hover:bg-white/[0.06] hover:text-neutral-200" aria-label="Edit your message" title="Edit message"><PenLine size={12}/> Edit</button>}
      </div>}
      {item.role==="assistant"&&item.content&&!item.pending&&<div className="relative mt-3 flex flex-wrap items-center gap-1.5">
        <button onClick={()=>onCopy(item.content)} className="tutor-icon-button inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-neutral-500 hover:bg-white/[0.06] hover:text-neutral-200"><Copy size={13}/> Copy</button>
        <button onClick={()=>onFeedback(item.id,"up")} aria-label="Like response" title="Helpful" className={"tutor-icon-button rounded-lg p-2 "+(feedbackValue==="up"?"bg-emerald-400/10 text-emerald-300":"text-neutral-500 hover:bg-white/[0.06] hover:text-neutral-200")}><ThumbsUp size={14}/></button>
        <button onClick={()=>onFeedback(item.id,"down")} aria-label="Dislike response" title="Not helpful" className={"tutor-icon-button rounded-lg p-2 "+(feedbackValue==="down"?"bg-rose-400/10 text-rose-300":"text-neutral-500 hover:bg-white/[0.06] hover:text-neutral-200")}><ThumbsDown size={14}/></button>
        <button onClick={()=>onDownloadMessage(item.id)} disabled={exporting} aria-label="Download response image" title="Download complete response as PNG" className="tutor-icon-button inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-neutral-500 hover:bg-white/[0.06] hover:text-neutral-200 disabled:opacity-50">{exporting?<LoaderCircle size={14} className="animate-spin"/>:<Download size={14}/>} {exporting?"Preparing image…":"Download image"}</button>
      </div>}
      {item.stopped&&<p className="mt-2 text-[11px] text-neutral-500">Generation stopped.</p>}
    </div>
  </article>;
});
export default function TutorChat({initialConversationId}:{initialConversationId?:string}={}){
  const [messages,setMessages]=useState<UiMessage[]>([]);
  const [history,setHistory]=useState<HistoryItem[]>([]);
  const [conversationId,setConversationId]=useState(initialConversationId??"");
  const [input,setInput]=useState("");
  const [editingMessageId,setEditingMessageId]=useState<string|null>(null);
  const [files,setFiles]=useState<File[]>([]);
  const [activity,setActivity]=useState<Activity|null>(null);
  const [activitySteps,setActivitySteps]=useState<Activity[]>([]);
  const [activityOpen,setActivityOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [incognito,setIncognito]=useState(false);
  const [thinkingEnabled,setThinkingEnabled]=useState(false);
  const [webSearchEnabled,setWebSearchEnabled]=useState(false);
  const [theme,setTheme]=useState<ThemePreference>("system");
  const appMode=useSyncExternalStore(subscribeWorkspaceMode,getWorkspaceModeSnapshot,()=> "chat");
  const setAppMode=useCallback((mode:WorkspaceMode)=>{
    try{localStorage.setItem(WORKSPACE_MODE_KEY,mode);}catch{}
    window.dispatchEvent(new Event(WORKSPACE_MODE_EVENT));
  },[]);
  const [modeMenuOpen,setModeMenuOpen]=useState(false);
  const [sidebarOpen,setSidebarOpen]=useState(false);
  const [liveOpen,setLiveOpen]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(true);
  const [notice,setNotice]=useState("");
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [compactMode,setCompactMode]=useState(false);
  const [reduceMotion,setReduceMotion]=useState(false);
  const [healthLoading,setHealthLoading]=useState(false);
  const [healthChecks,setHealthChecks]=useState<Array<{id:string;label:string;status:"connected"|"missing"|"error"|"optional";message:string}>>([]);
  const [feedback,setFeedback]=useState<Record<string,"up"|"down">>({});
  const [deleteTarget,setDeleteTarget]=useState<HistoryItem|null>(null);
  const [deletingId,setDeletingId]=useState("");
  const [installPrompt,setInstallPrompt]=useState<InstallPromptEvent|null>(null);
  const [installHelpOpen,setInstallHelpOpen]=useState(false);
  const [isStandalone,setIsStandalone]=useState(true);
  const [installPlatform,setInstallPlatform]=useState<"ios"|"android"|"desktop">("desktop");
  const [exportingId,setExportingId]=useState("");
  const [imageMode,setImageMode]=useState(false);
  const [imageGenerating,setImageGenerating]=useState(false);
  const [imageProgress,setImageProgress]=useState(4);
  const [imageAspect,setImageAspect]=useState("1 / 1");
  const [imageReference,setImageReference]=useState<string|undefined>(undefined);
  const [recording,setRecording]=useState(false);
  const [transcribing,setTranscribing]=useState(false);
  const toggleActivityOpen=useCallback(()=>setActivityOpen(value=>!value),[]);
  const closeLive=useCallback(()=>setLiveOpen(false),[]);
  const scrollRef=useRef<HTMLDivElement>(null);
  const messageContentRef=useRef<HTMLDivElement>(null);
  const shouldStickToBottom=useRef(true);
  const textareaRef=useRef<HTMLTextAreaElement>(null);
  const abortControllerRef=useRef<AbortController|null>(null);
  const mediaRecorderRef=useRef<MediaRecorder|null>(null);
  const recordingStreamRef=useRef<MediaStream|null>(null);
  const recordingChunksRef=useRef<Blob[]>([]);
  const speechRecognitionRef=useRef<SpeechRecognitionLike|null>(null);
  const dictationBaseRef=useRef("");
  useEffect(()=>()=>{abortControllerRef.current?.abort();speechRecognitionRef.current?.abort();mediaRecorderRef.current?.stop();recordingStreamRef.current?.getTracks().forEach(track=>track.stop());},[]);
  useEffect(()=>{
    const displayMode=window.matchMedia("(display-mode: standalone)");
    const updateStandalone=()=>{
      const iosStandalone=(navigator as Navigator&{standalone?:boolean}).standalone===true;
      setIsStandalone(displayMode.matches||iosStandalone);
    };
    const onBeforeInstall=(event:Event)=>{
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled=()=>{
      setIsStandalone(true);
      setInstallPrompt(null);
      setInstallHelpOpen(false);
    };
    const agent=navigator.userAgent;
    const initialFrame=requestAnimationFrame(()=>{
      setInstallPlatform(/iphone|ipad|ipod/i.test(agent)?"ios":/android/i.test(agent)?"android":"desktop");
      updateStandalone();
    });
    displayMode.addEventListener("change",updateStandalone);
    window.addEventListener("beforeinstallprompt",onBeforeInstall as EventListener);
    window.addEventListener("appinstalled",onInstalled);
    return()=>{
      cancelAnimationFrame(initialFrame);
      displayMode.removeEventListener("change",updateStandalone);
      window.removeEventListener("beforeinstallprompt",onBeforeInstall as EventListener);
      window.removeEventListener("appinstalled",onInstalled);
    };
  },[]);
  useEffect(()=>{
    const element=textareaRef.current;
    if(!element)return;
    element.style.height="auto";
    element.style.height=Math.min(element.scrollHeight,180)+"px";
  },[input]);
  const refreshHistory=useCallback(async()=>{
    try{const response=await fetch("/api/conversations");if(response.ok)setHistory(await response.json());}catch{}
  },[]);
  const syncConversationUrl=(id:string|null,replace=false)=>{
    if(typeof window==="undefined")return;
    const path=id?"/chat/"+encodeURIComponent(id):"/";
    if(window.location.pathname===path)return;
    const state={...(window.history.state??{}),tutorConversationId:id};
    if(replace)window.history.replaceState(state,"",path);
    else window.history.pushState(state,"",path);
  };
  useEffect(()=>{
    let active=true;
    queueMicrotask(()=>{
      if(!active)return;
      try{
        setCompactMode(localStorage.getItem("tutor:compact")==="true");
        setReduceMotion(localStorage.getItem("tutor:reduce-motion")==="true");
        const savedTheme=localStorage.getItem("tutor:theme");
        if(savedTheme==="system"||savedTheme==="light"||savedTheme==="dark")setTheme(savedTheme);
      }catch{}
    });
    queueMicrotask(()=>{
      if(!active)return;
      const desktop=window.matchMedia("(min-width: 1024px)").matches;
      let open=desktop;
      if(desktop){try{const saved=localStorage.getItem("tutor:desktop-sidebar");if(saved==="closed")open=false;else if(saved==="open")open=true;}catch{}}
      setSidebarOpen(open);
    });
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    const root=document.documentElement;
    const media=window.matchMedia("(prefers-color-scheme: light)");
    const applyTheme=()=>{
      const effective=theme==="system"?(media.matches?"light":"dark"):theme;
      root.dataset.theme=effective;
      root.dataset.themePreference=theme;
      root.style.colorScheme=effective;
      document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content",effective==="light"?"#f4f6fb":"#0b0d10");
    };
    applyTheme();
    if(theme!=="system")return;
    media.addEventListener("change",applyTheme);
    return()=>media.removeEventListener("change",applyTheme);
  },[theme]);
  const changeTheme=(value:ThemePreference)=>{
    setTheme(value);
    try{localStorage.setItem("tutor:theme",value);}catch{}
  };
  useEffect(()=>{
    if(!initialConversationId)return;
    let active=true;
    void (async()=>{
      try{
        const response=await fetch("/api/conversations/"+encodeURIComponent(initialConversationId));
        if(!response.ok)throw new Error("Conversation not found");
        const data=await response.json();
        if(active){shouldStickToBottom.current=true;setIncognito(false);setMessages(data.messages??[]);}
      }catch{if(active)setNotice("This conversation could not be loaded. Check the database connection.");}
    })();
    return()=>{active=false;};
  },[initialConversationId]);
  useEffect(()=>{
    let active=true;
    void (async()=>{
      try{
        const response=await fetch("/api/conversations");
        if(response.ok){
          const items=await response.json();
          if(active)setHistory(items);
        }
      }catch{}
    })();
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    const content=messageContentRef.current;
    const scroll=scrollRef.current;
    if(!content||!scroll||typeof ResizeObserver==="undefined")return;
    let frame:number|null=null;
    const observer=new ResizeObserver(()=>{
      if(!shouldStickToBottom.current||frame!==null)return;
      frame=requestAnimationFrame(()=>{
        frame=null;
        if(shouldStickToBottom.current)scroll.scrollTop=scroll.scrollHeight;
      });
    });
    observer.observe(content);
    return()=>{
      observer.disconnect();
      if(frame!==null)cancelAnimationFrame(frame);
    };
  },[]);
  useEffect(()=>{
    const handler=(event:KeyboardEvent)=>{
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();textareaRef.current?.focus();}
      if(event.key==="Escape"){
        setSidebarOpen(false);
        setDeleteTarget(null);
        setInstallHelpOpen(false);
        setSettingsOpen(false);
        setModeMenuOpen(false);
      }
    };
    window.addEventListener("keydown",handler);
    return ()=>window.removeEventListener("keydown",handler);
  },[]);
  useEffect(()=>{
    let request:AbortController|null=null;
    const restoreFromUrl=()=>{
      const match=window.location.pathname.match(/^\/chat\/([^/]+)$/);
      request?.abort();
      request=null;
      abortControllerRef.current?.abort();
      setActivity(null);setActivitySteps([]);
      if(!match){
        setConversationId("");setMessages([]);setIncognito(false);setFiles([]);setEditingMessageId(null);
        return;
      }
      const id=decodeURIComponent(match[1]);
      const controller=new AbortController();request=controller;
      setConversationId(id);setIncognito(false);setEditingMessageId(null);shouldStickToBottom.current=true;
      void fetch("/api/conversations/"+encodeURIComponent(id),{signal:controller.signal}).then(async response=>{
        if(!response.ok)throw new Error("Conversation not found");
        return response.json();
      }).then(data=>{
        if(!controller.signal.aborted)setMessages(data.messages??[]);
      }).catch(error=>{
        if(!controller.signal.aborted)setNotice(error instanceof Error?error.message:"Conversation could not be restored.");
      });
    };
    window.addEventListener("popstate",restoreFromUrl);
    return()=>{window.removeEventListener("popstate",restoreFromUrl);request?.abort();};
  },[]);
  const toggleSidebar=useCallback(()=>{
    setSidebarOpen(current=>{
      const next=!current;
      if(window.matchMedia("(min-width: 1024px)").matches){
        try{localStorage.setItem("tutor:desktop-sidebar",next?"open":"closed");}catch{}
      }
      return next;
    });
  },[]);
  const keepSidebarForViewport=()=>{
    if(!window.matchMedia("(min-width: 1024px)").matches)setSidebarOpen(false);
  };
  const changeAppMode=(mode:WorkspaceMode)=>setAppMode(mode);
  const toggleCompact=()=>setCompactMode(value=>{const next=!value;try{localStorage.setItem("tutor:compact",String(next));}catch{}return next;});
  const toggleReduceMotion=()=>setReduceMotion(value=>{const next=!value;try{localStorage.setItem("tutor:reduce-motion",String(next));}catch{}return next;});
  const checkServices=async()=>{
    setHealthLoading(true);
    try{
      const response=await fetch("/api/health",{cache:"no-store"});
      const data=await response.json();
      setHealthChecks(data.services??[]);
    }catch{
      setHealthChecks([{id:"api",label:"Tutor server",status:"error",message:"Cannot reach the local server. Restart npm run dev and try again."}]);
    }finally{setHealthLoading(false);}
  };
  const copyMessage=useCallback(async(content:string)=>{
    try{await navigator.clipboard.writeText(content);setNotice("Copied to clipboard.");}
    catch{setNotice("Clipboard access is unavailable in this browser.");}
  },[]);
  const editUserMessage=useCallback((message:UiMessage)=>{
    if(busy||message.role!=="user"||message.attachments?.length||isImageGenerationPrompt(message.content))return;
    setInput(message.content);
    setEditingMessageId(message.id);
    setImageMode(false);setImageReference(undefined);
    setNotice("");
    requestAnimationFrame(()=>textareaRef.current?.focus());
  },[busy]);
  const cancelMessageEdit=()=>{
    setEditingMessageId(null);
    setInput("");
    textareaRef.current?.focus();
  };
  const submitFeedback=useCallback(async(messageId:string,rating:"up"|"down")=>{
    const next=feedback[messageId]===rating?undefined:rating;
    setFeedback(current=>{const copy={...current};if(next)copy[messageId]=next;else delete copy[messageId];return copy;});
    if(incognito)return;
    try{const response=await fetch("/api/feedback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({conversationId,messageId,rating:next??null})});if(!response.ok)throw new Error("Feedback service unavailable");}
    catch{setNotice("Your feedback could not be saved.");}
  },[conversationId,feedback,incognito]);
  const downloadMessage=useCallback(async(messageId:string)=>{
    const node=document.getElementById("message-export-"+messageId);
    if(!node){setNotice("This response is not ready to export.");return;}
    setExportingId(messageId);
    try{
      await document.fonts.ready;
      const deadline=Date.now()+15000;
      while(node.querySelector('[data-export-ready="false"]')&&Date.now()<deadline){
        await new Promise(resolve=>window.setTimeout(resolve,100));
      }
      if(node.querySelector('[data-export-ready="false"]')){
        throw new Error("The diagram is still rendering. Please try downloading the image again.");
      }
      await Promise.all(Array.from(node.querySelectorAll("img")).map(image=>(image as HTMLImageElement).decode().catch(()=>undefined)));

      const {toPng}=await import("html-to-image");
      const backgroundColor=getComputedStyle(document.documentElement).getPropertyValue("--tutor-bg").trim()||"#0b0d10";
      const originalWidth=Math.ceil(node.getBoundingClientRect().width);
      const stage=document.createElement("div");
      stage.setAttribute("aria-hidden","true");
      stage.style.cssText="position:fixed;left:-100000px;top:0;z-index:-1;pointer-events:none;";

      const clone=node.cloneNode(true) as HTMLElement;
      clone.style.setProperty("width",originalWidth+"px","important");
      clone.style.setProperty("max-width","none","important");
      clone.style.setProperty("height","auto","important");
      clone.style.setProperty("overflow","visible","important");
      clone.style.setProperty("background-color",backgroundColor,"important");

      const originalMessage=node.querySelector<HTMLElement>(".message-content");
      const clonedMessage=clone.querySelector<HTMLElement>(".message-content");
      if(originalMessage&&clonedMessage){
        clonedMessage.style.setProperty("width",Math.ceil(originalMessage.getBoundingClientRect().width)+"px","important");
        clonedMessage.style.setProperty("max-width","none","important");
        clonedMessage.style.setProperty("overflow","visible","important");
      }

      const expandableSelectors=[".tutor-code-editor",".message-code-frame",".message-content pre",".message-content table",".tutor-canvas-table",".tutor-diagram",".tutor-chart",".tutor-chart .overflow-x-auto"];
      for(const selector of expandableSelectors){
        const originals=Array.from(node.querySelectorAll<HTMLElement>(selector));
        const copies=Array.from(clone.querySelectorAll<HTMLElement>(selector));
        copies.forEach((copy,index)=>{
          const original=originals[index];
          if(!original)return;
          const width=Math.max(original.scrollWidth,Math.ceil(original.getBoundingClientRect().width));
          copy.style.setProperty("width",width+"px","important");
          copy.style.setProperty("max-width","none","important");
          copy.style.setProperty("overflow","visible","important");
        });
      }

      stage.appendChild(clone);
      document.body.appendChild(stage);
      try{
        await document.fonts.ready;
        const width=Math.max(originalWidth,clone.scrollWidth,Math.ceil(clone.getBoundingClientRect().width));
        const height=Math.max(clone.scrollHeight,Math.ceil(clone.getBoundingClientRect().height));
        const pixelRatio=Math.min(2.5,18000/Math.max(width,height));
        const image=await toPng(clone,{
          pixelRatio,
          width,
          height,
          backgroundColor,
          cacheBust:true,
          style:{margin:"0",transform:"none"}
        });
        const link=document.createElement("a");
        link.download="Tutor-response-"+new Date().toISOString().slice(0,10)+".png";
        link.href=image;
        link.click();
        setNotice("Response image downloaded.");
      }finally{
        stage.remove();
      }
    }catch(error){setNotice(error instanceof Error?error.message:"Could not export this response.");}
    finally{setExportingId("");}
  },[]);
  const startDictation=async()=>{
    if(recording){
      speechRecognitionRef.current?.stop();
      speechRecognitionRef.current=null;
      mediaRecorderRef.current?.stop();
      setNotice("Finishing transcription… your recognized words remain visible in the message box.");
      return;
    }
    if(transcribing)return;
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      recordingStreamRef.current=stream;recordingChunksRef.current=[];
      dictationBaseRef.current=input.trimEnd();
      const Recognition=(window as SpeechRecognitionWindow).SpeechRecognition||(window as SpeechRecognitionWindow).webkitSpeechRecognition;
      if(Recognition){
        try{
          const recognition=new Recognition();
          recognition.continuous=true;recognition.interimResults=true;recognition.lang=navigator.language||"en-US";
          recognition.onresult=(event)=>{
            const finalParts:string[]=[],interimParts:string[]=[];
            for(let index=0;index<event.results.length;index++){
              const result=event.results[index],text=result?.[0]?.transcript?.trim();
              if(!text)continue;
              (result.isFinal?finalParts:interimParts).push(text);
            }
            const liveText=[...finalParts,...interimParts].join(" ").trim();
            const base=dictationBaseRef.current;
            setInput([base,liveText].filter(Boolean).join(base&&liveText?" ":""));
          };
          recognition.onerror=(event)=>{if(event.error&&event.error!=="no-speech"&&event.error!=="aborted")setNotice("Live word preview paused ("+event.error+"). Final transcription will still run when you stop.");};
          recognition.start();speechRecognitionRef.current=recognition;
        }catch{speechRecognitionRef.current=null;}
      }
      const mimeType=["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
      const recorder=new MediaRecorder(stream,mimeType?{mimeType}:undefined);
      mediaRecorderRef.current=recorder;
      recorder.ondataavailable=event=>{if(event.data.size)recordingChunksRef.current.push(event.data);};
      recorder.onstop=async()=>{
        setRecording(false);speechRecognitionRef.current?.stop();speechRecognitionRef.current=null;
        stream.getTracks().forEach(track=>track.stop());recordingStreamRef.current=null;
        const blob=new Blob(recordingChunksRef.current,{type:recorder.mimeType||"audio/webm"});recordingChunksRef.current=[];
        if(!blob.size)return;
        setTranscribing(true);setNotice("Checking the live words against the full audio transcription…");
        try{
          const form=new FormData();form.append("audio",blob,"voice-note."+(blob.type.includes("mp4")?"mp4":"webm"));
          const response=await fetch("/api/transcribe",{method:"POST",body:form});
          const data=await response.json();if(!response.ok)throw new Error(data.error||"Voice transcription failed.");
          const base=dictationBaseRef.current,text=String(data.text??"").trim();
          setInput([base,text].filter(Boolean).join(base&&text?" ":""));
          setNotice("Transcript ready ("+String(data.language??"auto")+"). Review the words and edit before sending.");
          textareaRef.current?.focus();
        }catch(error){setNotice(error instanceof Error?error.message:"Voice transcription failed.");}
        finally{setTranscribing(false);dictationBaseRef.current="";}
      };
      recorder.start();setRecording(true);
      setNotice(speechRecognitionRef.current?"Listening — words will appear live in the message box. Tap the microphone to finish.":"Listening — the full transcript will appear in the message box when you stop.");
    }catch(error){setNotice(error instanceof Error?error.message:"Microphone permission was not granted.");}
  };
  const newChat=(privateMode=false)=>{
    if(busy)return;
    setIncognito(privateMode);
    syncConversationUrl(null);
    setMessages([]);setConversationId("");setInput("");setEditingMessageId(null);setFiles([]);setImageReference(undefined);setImageMode(false);setWebSearchEnabled(false);setActivity(null);setActivitySteps([]);setNotice("");keepSidebarForViewport();setActivityOpen(false);textareaRef.current?.focus();
  };
  const toggleIncognito=()=>newChat(!incognito);
  const openConversation=async(id:string)=>{
    if(busy)return;
    try{
      const response=await fetch("/api/conversations/"+id);
      if(!response.ok)throw new Error("Unable to open conversation");
      const data=await response.json();syncConversationUrl(id);shouldStickToBottom.current=true;setIncognito(false);setWebSearchEnabled(false);setEditingMessageId(null);setConversationId(id);setMessages(data.messages??[]);setActivity(null);setActivitySteps([]);setActivityOpen(false);keepSidebarForViewport();
    }catch{setNotice("Conversation couldn't be opened. Check the database connection.");}
  };
  const deleteConversation=(item:HistoryItem)=>{
    if(busy){setNotice("Stop the current response before deleting a conversation.");return;}
    setDeleteTarget(item);
  };
  const confirmDeleteConversation=async()=>{
    const target=deleteTarget;
    if(!target||deletingId)return;
    setDeletingId(target.id);
    try{
      const response=await fetch("/api/conversations/"+encodeURIComponent(target.id),{method:"DELETE"});
      if(!response.ok)throw new Error("Delete request failed");
      setHistory(current=>current.filter(item=>item.id!==target.id));
      if(conversationId===target.id)newChat(false);
      setDeleteTarget(null);
    }catch{
      setNotice("This conversation could not be deleted. Please try again.");
    }finally{
      setDeletingId("");
    }
  };
  const installApp=async()=>{
    const prompt=installPrompt;
    if(!prompt){setInstallHelpOpen(true);return;}
    try{
      await prompt.prompt();
      const choice=await prompt.userChoice;
      if(choice.outcome==="accepted")setNotice("Tutor is being installed. Open it from your Home Screen or app launcher.");
    }catch{
      setInstallHelpOpen(true);
    }finally{
      setInstallPrompt(null);
    }
  };
  const generateImageFromPrompt=async(prompt:string)=>{
    const user:UiMessage={id:crypto.randomUUID(),role:"user",content:"🎨 "+prompt,createdAt:new Date().toISOString()};
    const assistant:UiMessage={id:crypto.randomUUID(),role:"assistant",content:"",createdAt:new Date().toISOString(),pending:true};
    const imageConversationId=conversationId||crypto.randomUUID();
    setConversationId(imageConversationId);if(!incognito)syncConversationUrl(imageConversationId);
    setMessages(current=>[...current,user,assistant]);setInput("");setImageMode(false);setImageGenerating(true);setBusy(true);setNotice("");
    const selectedImageFiles=[...files];setFiles([]);setImageProgress(4);
    const promptLower=prompt.toLowerCase();
    setImageAspect(/poster|পোস্টার|portrait|পোর্ট্রেট|cover/.test(promptLower)?"2 / 3":/thumbnail|থাম্বনেইল|youtube|banner|ব্যানার|landscape/.test(promptLower)?"16 / 9":/story|reel|9:16|vertical/.test(promptLower)?"4 / 7":/4:5|instagram post/.test(promptLower)?"4 / 5":"1 / 1");
    setActivity({label:"Preparing image",status:"active",kind:"preparing",detail:"Checking Cloudflare Workers AI models and preparing the requested format"});
    setActivitySteps([{id:"image-prepare",label:"Preparing image",status:"active",kind:"preparing",detail:"Checking Cloudflare Workers AI models and preparing the requested format"}]);
    setActivityOpen(true);
    shouldStickToBottom.current=true;
    const imageController=new AbortController();abortControllerRef.current=imageController;
    try{
      const form=new FormData();form.set("prompt",prompt);form.set("conversationId",imageConversationId);form.set("incognito",String(incognito));
      for(const file of selectedImageFiles){if(!file.type.startsWith("image/"))throw new Error("Image generation only accepts image reference files.");form.append("files",file,file.name);}
      if(imageReference){
        const referenceBlob=await (await fetch(imageReference)).blob();
        form.append("files",new File([referenceBlob],"tutor-reference.png",{type:referenceBlob.type||"image/png"}));
      }
      const response=await fetch("/api/images/generate",{method:"POST",body:form,signal:imageController.signal});
      if(!response.ok||!response.body){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Image generation failed.");}
      const reader=response.body.getReader();const decoder=new TextDecoder();let buffer="";let completedImage:Record<string,unknown>|null=null;let persistenceWarning="";
      const processFrame=(frame:string)=>{
        for(const line of frame.split(/\r?\n/).filter(item=>item.startsWith("data:"))){
          const raw=line.slice(5).trim();if(!raw)continue;
          const event=JSON.parse(raw) as {type:string;progress?:{percent:number;stage:string;detail?:string;width?:number;height?:number;aspectRatio?:string;model?:string;provider?:string;attempt?:number;attempts?:number;failedModel?:string};image?:Record<string,unknown>;message?:string;content?:string};
          if(event.type==="progress"&&event.progress){
            const item=event.progress;const percent=Math.max(0,Math.min(100,Number(item.percent)||0));setImageProgress(percent);if(item.width&&item.height)setImageAspect(item.width+" / "+item.height);
            const modelInfo=item.model?[item.provider||"Cloudflare Workers AI",item.model,item.attempt?"model "+item.attempt+"/"+(item.attempts??"?"):""].filter(Boolean).join(" · "):"";
            const progressDetail=[item.detail,modelInfo].filter(Boolean).join(" · ");
            setActivity({label:item.stage,status:"active",kind:"analysing",detail:(progressDetail||"Creating your image")+" · "+percent+"%"});
            setActivitySteps(current=>{
              const next={id:"image-stage-"+(item.attempt??0)+"-"+percent,label:item.stage,status:"active",kind:"analysing",detail:(progressDetail||"Preparing the visual composition")+" · "+percent+"%"};
              const last=current.at(-1);
              if(last&&last.label===next.label)return current.map((step,index)=>index===current.length-1?{...step,...next}:step);
              return [...current.map(step=>({...step,status:"complete"})),next].slice(-8);
            });
          }else if(event.type==="warning"&&event.message){
            persistenceWarning=event.message;
            setNotice(event.message);
          }else if(event.type==="complete"&&event.image){completedImage=event.image;}
          else if(event.type==="error")throw new Error(event.message||"Image generation failed.");
        }
      };
      while(true){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});const frames=buffer.split(/\r?\n\r?\n/);buffer=frames.pop()??"";for(const frame of frames)processFrame(frame);}
      buffer+=decoder.decode();if(buffer.trim())processFrame(buffer);
      if(!completedImage)throw new Error("The image service ended without a completed image.");
      const generated=completedImage as unknown as import("@/lib/types").GeneratedImage;
      const imageSource=typeof generated.url==="string"&&generated.url
        ?generated.url
        :typeof generated.dataUrl==="string"?generated.dataUrl:"";
      if(!imageSource)throw new Error("Tutor finished the image request but did not return a viewable image. Please try again.");
      const readyImage={...generated,url:imageSource};
      const message:UiMessage={...assistant,content:"Your image is ready.",pending:false,images:[readyImage]};
      setMessages(current=>current.map(item=>item.id===assistant.id?message:item));
      if(!incognito)await refreshHistory();
      setImageReference(undefined);setNotice(incognito?"Private image generated; it is not saved to history.":persistenceWarning||"Image generated, watermarked and saved to this conversation.");
    }catch(error){
      const aborted=imageController.signal.aborted||(error instanceof Error&&error.name==="AbortError");
      const message=aborted?"Image generation stopped.":error instanceof Error?error.message:"Image generation failed.";
      setMessages(current=>current.map(item=>item.id===assistant.id?{...item,content:message,pending:false,stopped:aborted}:item));setImageReference(undefined);
    }finally{
      if(abortControllerRef.current===imageController)abortControllerRef.current=null;
      setBusy(false);setImageGenerating(false);setActivity(null);setActivitySteps([]);setFiles([]);
    }
  };
  const editGeneratedImage=useCallback(async(image:{url?:string;dataUrl?:string})=>{
    try{const source=image.url||image.dataUrl;if(!source)throw new Error("Image is not available.");const response=await fetch(source);if(!response.ok)throw new Error("Image could not be loaded for editing.");const blob=await response.blob();const reader=new FileReader();const data=await new Promise<string>((resolve,reject)=>{reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob);});setImageReference(data);setImageMode(true);setInput("Edit this image: ");textareaRef.current?.focus();setNotice("Describe the changes you want to make.");}catch(error){setNotice(error instanceof Error?error.message:"Could not prepare the image for editing.");}
  },[]);
  const downloadGeneratedImage=useCallback((image:{url?:string;dataUrl?:string;filename?:string})=>{
    const source=image.url||image.dataUrl;if(!source){setNotice("This image is not available to download.");return;}
    const link=document.createElement("a");link.href=source+(source.startsWith("/api/images/")?"?download=1":"");link.download=image.filename||("Tutor-image-"+Date.now()+".png");document.body.appendChild(link);link.click();link.remove();
  },[]);
  const sendMessage=async(override?:string)=>{
    const text=(override??input).trim();
    const editedId=override?null:editingMessageId;
    if(!editedId&&!override&&text&&(imageMode||isImageGenerationPrompt(text))){await generateImageFromPrompt(text);return;}
    if((!text&&!files.length)||busy)return;
    const id=conversationId||crypto.randomUUID();
    let editedBase:UiMessage[]|null=null;
    if(editedId){
      const index=messages.findIndex(item=>item.id===editedId&&item.role==="user");
      if(index<0){setEditingMessageId(null);setNotice("That message is no longer available to edit.");return;}
      editedBase=messages.slice(0,index);
    }
    shouldStickToBottom.current=true;setConversationId(id);if(!incognito)syncConversationUrl(id);setBusy(true);setNotice("");
    if(editedId){
      try{
        if(!incognito){
          const editResponse=await fetch("/api/conversations/"+encodeURIComponent(id),{
            method:"PATCH",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify({fromMessageId:editedId})
          });
          const editData=await editResponse.json().catch(()=>({}));
          if(!editResponse.ok)throw new Error(editData.error||"This message could not be edited.");
        }
        setMessages(editedBase??[]);
        setEditingMessageId(null);
      }catch(error){
        setBusy(false);
        setNotice(error instanceof Error?error.message:"This message could not be edited.");
        return;
      }
    }
    const abortController=new AbortController();abortControllerRef.current=abortController;
    const audioFiles=files.filter(file=>file.type.startsWith("audio/"));
    const uploadFiles=files.filter(file=>!file.type.startsWith("audio/"));
    const firstLabel=audioFiles.length?"Preparing audio transcription":files.length?"Preparing attachments":"Preparing your request";
    const firstKind=audioFiles.length?"transcribing":files.length?"analysing":"preparing";
    setActivity({label:firstLabel,status:"active",kind:firstKind,detail:"Starting the requested task"});
    setActivitySteps([{id:"request",label:firstLabel,status:"active",kind:firstKind,detail:"Starting the requested task"}]);
    setActivityOpen(true);
    const selected=[...files];
    const user:UiMessage={id:crypto.randomUUID(),role:"user",content:text,createdAt:new Date().toISOString(),attachments:selected.map(file=>({name:file.name,type:file.type,size:file.size}))};
    const assistant:UiMessage={id:crypto.randomUUID(),role:"assistant",content:"",createdAt:new Date().toISOString(),pending:true,sources:[]};
    setMessages(current=>[...(editedBase??current),user,assistant]);setInput("");setEditingMessageId(null);
    if(textareaRef.current)textareaRef.current.style.height="auto";
    try{
      let finalText=text;
      for(const audioFile of audioFiles){
        setTranscribing(true);setActivity({label:"Transcribing "+audioFile.name,status:"active"});
        const audioForm=new FormData();audioForm.append("audio",audioFile,audioFile.name);
        const transcription=await fetch("/api/transcribe",{method:"POST",body:audioForm,signal:abortController.signal});
        const data=await transcription.json();
        if(!transcription.ok)throw new Error(data.error||"Audio transcription failed.");
        finalText=[finalText,String(data.text??"").trim()].filter(Boolean).join("\n\n");
      }
      setTranscribing(false);
      setMessages(current=>current.map(item=>item.id===user.id?{...item,content:finalText}:item));
      const form=new FormData();form.append("message",finalText);form.append("conversationId",id);form.append("incognito",String(incognito));
      form.append("thinking",String(thinkingEnabled));form.append("webSearch",String(webSearchEnabled));
      form.append("audioAttachments",JSON.stringify(audioFiles.map(file=>({name:file.name,type:file.type,size:file.size}))));
      uploadFiles.forEach(file=>form.append("files",file));
      const response=await fetch("/api/chat",{method:"POST",body:form,signal:abortController.signal});
      if(!response.ok||!response.body){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Request failed.");}
      const reader=response.body.getReader(),decoder=new TextDecoder();
      let buffer="";
      let writingStarted=false;
      const processFrame=(frame:string)=>{
        const dataLines=frame.split(/\r?\n/).filter(line=>line.startsWith("data:"));
        for(const dataLine of dataLines){
          const raw=dataLine.slice(5).trim();
          if(!raw)continue;
          const event=JSON.parse(raw);
          if(event.type==="status"){
            const kind=String(event.status??"preparing");
            const next={id:crypto.randomUUID(),label:String(event.label??"Working"),status:"active",kind,detail:typeof event.detail==="string"?event.detail:""};
            setActivity(next);
            setActivityOpen(true);
            setActivitySteps(current=>{
              const last=current.at(-1);
              if(last&&last.label===next.label&&last.kind===next.kind){
                return current.map((step,index)=>index===current.length-1?{...step,...next}:step);
              }
              return [...current.map(step=>({...step,status:"complete"})),next].slice(-8);
            });
          }else if(event.type==="reset"){
            writingStarted=false;
            setMessages(current=>current.map(item=>item.id===assistant.id?{...item,content:""}:item));
            setActivityOpen(true);
          }else if(event.type==="sources"){
            setMessages(current=>current.map(item=>item.id===assistant.id?{...item,sources:event.sources}:item));
          }else if(event.type==="token"){
            if(!writingStarted){writingStarted=true;setActivityOpen(false);}
            setMessages(current=>current.map(item=>item.id===assistant.id?{...item,content:item.content+event.token}:item));
          }else if(event.type==="warning"){
            setNotice(event.message);
          }else if(event.type==="error"){
            throw new Error(event.message);
          }else if(event.type==="done"){
            setMessages(current=>current.map(item=>item.id===assistant.id?{...item,pending:false}:item));
          }
        }
      };
      while(true){
        const part=await reader.read();
        if(part.done)break;
        buffer+=decoder.decode(part.value,{stream:true});
        const frames=buffer.split(/\r?\n\r?\n/);
        buffer=frames.pop()??"";
        for(const frame of frames)processFrame(frame);
      }
      buffer+=decoder.decode();
      if(buffer.trim())processFrame(buffer);
      setMessages(current=>current.map(item=>item.id===assistant.id?{...item,pending:false}:item));
      if(!incognito)await refreshHistory();
    }catch(error){
      const aborted=abortController.signal.aborted||(error instanceof Error&&error.name==="AbortError");
      if(aborted){
        setMessages(current=>current.map(item=>item.id===assistant.id?{...item,pending:false,stopped:true}:item));
      }else{
        const message=error instanceof Error?error.message:"Something went wrong.";
        setMessages(current=>current.map(item=>item.id===assistant.id?{...item,content:item.content?item.content+"\n\n"+message:message,pending:false}:item));
      }
    }finally{
      setTranscribing(false);
      if(abortControllerRef.current===abortController)abortControllerRef.current=null;
      setBusy(false);setActivity(null);setActivitySteps([]);setFiles([]);textareaRef.current?.focus();}
  };
  const stopGeneration=()=>{abortControllerRef.current?.abort();};
  const addFiles=(incoming:FileList|null)=>{
    if(!incoming)return;
    const next=files.concat(Array.from(incoming));
    if(next.length>3){setNotice("You can attach up to 3 files per message.");return;}
    const large=next.find(file=>file.size>10*1024*1024);
    if(large){setNotice(large.name+" exceeds the 10 MB file limit.");return;}
    setFiles(next);setNotice("");
  };
  const handleKeyDown=(event:ReactKeyboardEvent<HTMLTextAreaElement>)=>{
    if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void sendMessage();}
  };
  const firstUserMessage=messages.find(item=>item.role==="user"&&item.content.trim());
  const storedConversationTitle=history.find(item=>item.id===conversationId)?.title?.trim();
  const activeTitle=conversationId?(storedConversationTitle&&storedConversationTitle!=="New chat"?storedConversationTitle:firstUserMessage?.content.trim()||storedConversationTitle||"Conversation"):"Tutor";
  const titleWords=activeTitle.split(/\s+/).filter(Boolean);
  const headerTitle=titleWords.length>3?titleWords.slice(0,3).join(" ")+"…":activeTitle;
  if(appMode==="code")return <CodeWorkspace onExit={()=>changeAppMode("chat")} theme={theme} onToggleTheme={()=>changeTheme(theme==="dark"?"light":"dark")} onOpenLive={()=>setLiveOpen(true)} liveOpen={liveOpen} onCloseLive={closeLive} thinkingEnabled={thinkingEnabled}/>;
  return <main className="tutor-app flex h-[100svh] min-w-0 overflow-hidden bg-[#101010] text-neutral-100" data-theme={theme} data-density={compactMode?"compact":"comfortable"} data-reduced-motion={reduceMotion}>
    {sidebarOpen&&<button className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={()=>setSidebarOpen(false)} aria-label="Close menu"/>}
    <aside aria-label="Conversation sidebar" data-collapsed={!sidebarOpen} className={"tutor-sidebar tutor-sidebar-shell fixed inset-y-0 left-0 z-40 flex w-[min(86vw,320px)] shrink-0 flex-col overflow-visible border-r border-white/[0.07] bg-[#151515] transition-[width,transform] duration-200 lg:static lg:translate-x-0 "+(sidebarOpen?"translate-x-0 lg:w-[278px] lg:translate-x-0":"-translate-x-full lg:translate-x-0 lg:w-14 lg:border-r")}>
      <div className="tutor-sidebar-top flex h-16 items-center justify-between px-3">
        <div className="tutor-mode-switcher relative min-w-0">
          <button onClick={()=>setModeMenuOpen(value=>!value)} aria-expanded={modeMenuOpen} aria-haspopup="menu" aria-label="Choose workspace" title="Choose workspace" className="tutor-sidebar-brand flex min-w-0 items-center gap-2.5 rounded-xl px-1 py-1.5 text-left transition hover:bg-white/[0.06]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl tutor-brand-mark bg-white text-black"><span className="text-lg font-semibold">T</span></span>
            <span className="tutor-sidebar-brand-label text-[17px] font-semibold tracking-tight">Tutor</span>
            <ChevronDown size={14} className="ml-auto shrink-0 text-neutral-500"/>
          </button>
          {modeMenuOpen&&<div role="menu" aria-label="Workspace selector" className="tutor-mode-popover absolute left-0 top-[calc(100%+8px)] z-[90] w-[236px] rounded-2xl border border-white/10 p-1.5 shadow-2xl">
            <button role="menuitem" onClick={()=>{changeAppMode("chat");setModeMenuOpen(false);}} className="tutor-mode-option" aria-current="page">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-300/10 text-sky-200"><Sparkles size={16}/></span>
              <span className="min-w-0 flex-1"><span className="block text-xs font-semibold">Tutor</span><span className="mt-0.5 block text-[10px] text-neutral-500">Chat and learning</span></span>
              <Check size={14} className="text-sky-200"/>
            </button>
            <button role="menuitem" onClick={()=>{changeAppMode("code");setModeMenuOpen(false);setSidebarOpen(false);}} className="tutor-mode-option">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-300/10 text-violet-200"><Code2 size={16}/></span>
              <span className="min-w-0 flex-1"><span className="block text-xs font-semibold">Tutor X</span><span className="mt-0.5 block text-[10px] text-neutral-500">Agentic code workspace</span></span>
              <ChevronRight size={14} className="text-neutral-500"/>
            </button>
          </div>}
        </div>
        <button onClick={toggleSidebar} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-neutral-400 transition hover:bg-white/[0.08] hover:text-white" aria-label={sidebarOpen?"Collapse sidebar":"Expand sidebar"} title={sidebarOpen?"Collapse sidebar":"Expand sidebar"}>{sidebarOpen?<PanelLeftClose size={18}/>:<PanelLeftOpen size={18}/>}</button>
      </div>
      <div className="tutor-new-chat-wrap px-3 pt-3"><button onClick={()=>newChat()} className="tutor-new-chat flex w-full items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-3 text-sm font-medium transition hover:bg-white/[0.1]" aria-label="New chat" title="New chat"><MessageSquarePlus size={17}/><span className="tutor-new-chat-label">New chat</span><span className="ml-auto text-[10px] text-neutral-500">⌘ K</span></button></div>
      <div className="tutor-history-panel mt-6 flex min-h-0 flex-1 flex-col px-3">
        <button onClick={()=>setHistoryOpen(value=>!value)} className="tutor-history-heading flex items-center justify-between px-3 pb-2 text-[10px] font-semibold uppercase tracking-[.16em] text-neutral-500"><span>Recent chats</span>{historyOpen?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</button>
        {historyOpen&&<div className="tutor-history-list min-h-0 flex-1 space-y-1 overflow-y-auto">
          {history.map(item=><div key={item.id} className={"tutor-history-item group flex min-w-0 items-center rounded-lg transition hover:bg-white/[0.06] "+(conversationId===item.id?"is-active bg-white/[0.07] text-white":"text-neutral-400")}><button onClick={()=>void openConversation(item.id)} aria-current={conversationId===item.id?"page":undefined} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2.5 text-left text-xs"><MessageSquarePlus size={14} className="shrink-0 opacity-60"/><span className="truncate">{item.title||"New chat"}</span></button><button onClick={()=>deleteConversation(item)} disabled={busy} className="mr-1 rounded-md p-1.5 text-neutral-500 opacity-100 transition hover:bg-rose-400/10 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30 sm:opacity-0 sm:group-hover:opacity-100" aria-label={"Delete "+item.title} title="Delete conversation"><Trash2 size={13}/></button></div>)}
          {!history.length&&<p className="px-3 py-3 text-xs text-neutral-600">Your conversations will appear here.</p>}
        </div>}
      </div>
      <div className="tutor-sidebar-profile border-t border-white/[0.07] p-3"><div className="flex items-center gap-3 rounded-xl px-2 py-2"><div className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-700 text-xs font-semibold">T</div><div className="min-w-0 flex-1"><p className="text-xs font-medium">Tutor</p><p className="mt-0.5 text-[10px] text-neutral-500">Personal workspace</p></div><button onClick={()=>setSettingsOpen(true)} className="rounded-lg p-2 text-neutral-500 hover:bg-white/[0.06]" aria-label="Settings"><Settings2 size={16}/></button></div></div>
    </aside>
    <section className="relative flex min-w-0 flex-1 flex-col">
      <header className="tutor-header tutor-topbar flex h-16 shrink-0 items-center justify-between border-b border-white/[0.06] px-3 sm:px-5">
        <div className="flex items-center gap-2"><button onClick={()=>setSidebarOpen(true)} className="tutor-mobile-sidebar-toggle tutor-icon-button flex h-10 w-10 items-center justify-center rounded-xl p-0 text-neutral-400 transition hover:bg-white/[0.06] hover:text-white lg:hidden" aria-label="Open sidebar" title="Open sidebar"><Menu size={18}/></button><span className="min-w-0 max-w-[min(58vw,420px)] truncate text-sm font-medium text-neutral-200" title={activeTitle}>{headerTitle}</span>{incognito&&<span className="ml-1 flex items-center gap-1.5 rounded-full border border-white/10 px-2 py-1 text-[10px] text-neutral-300"><VenetianMask size={12}/> Private</span>}</div>
        <div className="flex items-center gap-1">{!isStandalone&&<button onClick={()=>void installApp()} className="rounded-lg p-2 text-neutral-400 hover:bg-white/[0.06] hover:text-white" aria-label="Install Tutor app" title="Install Tutor app"><Download size={18}/></button>}<button onClick={toggleIncognito} className={"rounded-lg p-2 transition "+(incognito?"bg-white/10 text-white":"text-neutral-400 hover:bg-white/[0.06] hover:text-white")} aria-label={incognito?"Exit private chat":"Start private chat"} title={incognito?"Exit private chat":"New private chat"}><VenetianMask size={18}/></button></div>
      </header>
      <div className="chat-scroll tutor-chat-scroll min-h-0 flex-1 overflow-y-auto" ref={scrollRef} onScroll={event=>{const element=event.currentTarget;shouldStickToBottom.current=element.scrollHeight-element.scrollTop-element.clientHeight<120;}}>
        <div ref={messageContentRef} className={"tutor-chat-content mx-auto w-full max-w-3xl px-4 sm:px-6 "+(messages.length?"pb-10 pt-7":"flex min-h-full flex-col justify-center pb-20 pt-10")}>
          {!messages.length?<div className="mx-auto w-full max-w-2xl">
            <div className="tutor-welcome-hero mb-8 text-center"><div className="tutor-home-orb mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-[22px] border border-white/10 bg-white/[0.04]"><Sparkles size={25}/></div><h1 className="tutor-home-title text-3xl font-semibold tracking-tight sm:text-[42px]">What can I help with?</h1><p className="tutor-home-subtitle mt-3 text-sm sm:text-[15px]">Ask anything, explore the web, or share a file.</p></div>
            <div className="tutor-suggestion-grid grid gap-2 sm:grid-cols-3">{suggestions.map(item=><button key={item.title} onClick={()=>void sendMessage(item.prompt)} className="tutor-suggestion rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 text-left transition hover:border-white/20 hover:bg-white/[0.05]"><Sparkles size={17} className="mb-4 text-neutral-400"/><p className="text-xs font-medium text-neutral-200">{item.title}</p><p className="mt-1.5 text-[11px] leading-5 text-neutral-500">{item.prompt}</p></button>)}</div>
          </div>:<div className="tutor-message-stack flex flex-col">
            {messages.map((item,index)=><MessageItem
              key={item.id}
              item={item}
              isLast={index===messages.length-1}
              feedbackValue={feedback[item.id]}
              exporting={exportingId===item.id}
              imageGenerating={item.pending?imageGenerating:false}
              imageProgress={item.pending?imageProgress:0}
              imageAspect={item.pending?imageAspect:"1 / 1"}
              activity={item.pending?activity:null}
              activitySteps={item.pending?activitySteps:EMPTY_STEPS}
              activityOpen={item.pending?activityOpen:false}
              onToggleActivity={toggleActivityOpen}
              onCopy={copyMessage}
              onEditUser={editUserMessage}
              onFeedback={submitFeedback}
              onDownloadMessage={downloadMessage}
              onEditImage={editGeneratedImage}
              onDownloadImage={downloadGeneratedImage}
            />)}
            {activitySteps.length>0&&busy&&!messages.some(item=>item.role==="assistant"&&item.pending)&&<div className="tutor-activity tutor-workflow ml-1 w-full max-w-lg overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025]" role="status" aria-live="polite">
              <button onClick={toggleActivityOpen} className="flex w-full items-center gap-3 px-3 py-3 text-left" aria-expanded={activityOpen}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-300/10"><ActivityGlyph kind={activity?.kind??activitySteps.at(-1)?.kind}/></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-neutral-200">{activity?.label??"Working on your request"}</span>
                  <span className="mt-0.5 block truncate text-[10px] text-neutral-500">{activity?.detail||"Working through the task"}</span>
                </span>
                <span className="shrink-0 text-[10px] tabular-nums text-neutral-500">{activitySteps.length} steps</span>
                {activityOpen?<ChevronUp size={14} className="shrink-0 text-neutral-500"/>:<ChevronDown size={14} className="shrink-0 text-neutral-500"/>}
              </button>
              {activityOpen&&<ol className="space-y-0 border-t border-white/[0.07] px-3 py-2.5">
                {activitySteps.map((step,index)=><li key={step.id??step.label+"-"+index} className="flex min-w-0 items-start gap-3 py-2">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.045]">
                    {step.status==="complete"?<ActivityGlyph kind={step.kind} complete/>:<ActivityGlyph kind={step.kind}/>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={"block text-xs "+(step.status==="active"?"font-medium text-neutral-200":"text-neutral-500")}>{step.label}</span>
                    {step.detail&&<span className="mt-0.5 block break-words text-[10px] leading-4 text-neutral-500">{step.detail}</span>}
                  </span>
                  {step.status==="active"&&<LoaderCircle size={13} className="mt-1 shrink-0 animate-spin text-sky-300"/>}
                </li>)}
              </ol>}
            </div>}
          </div>}
        </div>
      </div>
      <div className="tutor-composer-dock shrink-0 px-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] pt-2 sm:px-6 sm:pb-5">
        <div className="tutor-composer-wrap mx-auto max-w-3xl">
          {notice&&<div className="mb-2 flex items-center justify-between rounded-xl border border-white/10 bg-[#1b1b1b] px-3 py-2 text-xs text-neutral-300">{notice}<button onClick={()=>setNotice("")} aria-label="Dismiss"><X size={14}/></button></div>}
          <div className="tutor-composer rounded-[24px] border border-white/[0.12] bg-[#1c1c1c] p-2 shadow-[0_12px_38px_rgba(0,0,0,.28)] transition focus-within:border-white/20">
          {files.length>0&&<div className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{files.map((file,index)=><FilePreview key={file.name+"-"+file.lastModified+"-"+index} file={file} uploading={busy} onRemove={()=>setFiles(current=>current.filter((_,i)=>i!==index))}/>)}</div>}
          {recording&&<div className="mb-2 flex items-center gap-2 rounded-xl border border-rose-300/15 bg-rose-400/10 px-3 py-2 text-xs text-rose-100"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-300"/><span>Recording your voice…</span><span className="ml-auto flex h-5 items-center gap-[3px]" aria-label="Microphone audio waveform">{Array.from({length:14},(_,index)=><span key={index} className="dictation-wave" style={{animationDelay:(index*35)+"ms"}}/>)}</span><span className="ml-2 text-[10px] text-rose-100/60">Tap mic to finish</span></div>}
          {transcribing&&<div className="mb-2 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-neutral-300"><LoaderCircle size={13} className="animate-spin"/> Detecting language and transcribing speech…</div>}
            {editingMessageId&&<div className="mb-2 flex items-center gap-2 rounded-xl border border-sky-400/20 bg-sky-400/[0.07] px-3 py-2 text-xs text-sky-800 dark:text-sky-100">
              <PenLine size={13} className="shrink-0"/>
              <span className="min-w-0 flex-1 truncate">Editing message · sending will replace this message and later replies</span>
              <button type="button" onClick={cancelMessageEdit} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition hover:bg-black/10" aria-label="Cancel message edit" title="Cancel edit"><X size={14}/></button>
            </div>}
            <textarea ref={textareaRef} value={input} onChange={event=>setInput(event.target.value)} onKeyDown={handleKeyDown} aria-label="Message Tutor" placeholder={imageMode?"Describe the image you want Tutor to create…":"Message Tutor"} enterKeyHint="send" autoComplete="off" autoCorrect="on" spellCheck rows={1} className="tutor-input max-h-36 min-h-9 w-full resize-none bg-transparent px-2.5 py-2 text-sm leading-6 text-neutral-100 outline-none placeholder:text-neutral-500"/>
            <div className="tutor-composer-toolbar flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5">
                <ComposerActionMenus
                  disabled={busy}
                  imageMode={imageMode}
                  thinkingEnabled={thinkingEnabled}
                  webSearchEnabled={webSearchEnabled}
                  onFilesSelected={addFiles}
                  onCreateImage={()=>{setImageMode(true);textareaRef.current?.focus();}}
                  onToggleThinking={()=>setThinkingEnabled(value=>!value)}
                  onToggleWebSearch={()=>setWebSearchEnabled(value=>!value)}
                />
                <ComposerActiveModes
                  imageMode={imageMode}
                  thinkingEnabled={thinkingEnabled}
                  webSearchEnabled={webSearchEnabled}
                  onDisableImage={()=>{setImageMode(false);setImageReference(undefined);}}
                  onDisableThinking={()=>setThinkingEnabled(false)}
                  onDisableSearch={()=>setWebSearchEnabled(false)}
                />
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" onClick={()=>void startDictation()} disabled={busy||transcribing} className={"tutor-composer-mic-button flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition "+(recording?"bg-rose-400/15 text-rose-200":"text-neutral-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-40")} aria-label={recording?"Stop voice input":transcribing?"Transcribing voice":"Voice typing"} title={recording?"Stop recording":transcribing?"Transcribing…":"Voice typing"}>{recording?<MicOff size={17}/>:transcribing?<LoaderCircle size={16} className="animate-spin"/>:<Mic size={17}/>}</button>
                <button type="button" data-live-launcher onClick={()=>setLiveOpen(true)} className="tutor-composer-voice-button flex h-10 w-10 shrink-0 flex-none items-center justify-center rounded-full p-0 text-neutral-400 transition hover:bg-white/[0.08] hover:text-white" aria-label="Start live voice conversation" title="Start live voice conversation"><AudioLines size={18}/></button>
                <button type="button" onClick={()=>busy?stopGeneration():void sendMessage()} disabled={!busy&&!input.trim()&&!files.length} className={"relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition "+(busy?"bg-[#343a44] text-white hover:bg-[#454d59]":"bg-white text-black hover:bg-neutral-200 disabled:cursor-not-allowed disabled:bg-neutral-700 disabled:text-neutral-500")} aria-label={busy?"Stop response":"Send message"} title={busy?"Stop response":"Send message"}>{busy?<span className="relative flex h-8 w-8 items-center justify-center"><LoaderCircle size={30} strokeWidth={1.7} className="absolute inset-0 animate-spin"/><Square size={10} fill="currentColor" strokeWidth={1.5}/></span>:<ArrowUp size={19}/>}</button>
              </div>
            </div>
          </div>
          <p className="mt-2 text-center text-[10px] text-neutral-600">Tutor can make mistakes. Check important information.</p>
        </div>
      </div>
    </section>
    {deleteTarget&&<div className="tutor-dialog-backdrop tutor-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4" onClick={()=>{if(!deletingId)setDeleteTarget(null);}}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="tutor-delete-title" aria-describedby="tutor-delete-description" className="tutor-dialog w-full max-w-sm rounded-3xl p-5 sm:p-6" onClick={event=>event.stopPropagation()}>
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-rose-300/15 bg-rose-400/10 text-rose-200"><Trash2 size={19}/></div>
        <h2 id="tutor-delete-title" className="text-base font-semibold tracking-tight">Delete this conversation?</h2>
        <p id="tutor-delete-description" className="mt-2 break-words text-sm leading-6 text-neutral-400">“{deleteTarget.title||"New chat"}” will be permanently removed from your chat history. This cannot be undone.</p>
        <div className="mt-6 flex gap-2">
          <button onClick={()=>setDeleteTarget(null)} disabled={!!deletingId} className="flex-1 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-neutral-300 transition hover:bg-white/[0.06] disabled:opacity-40">Cancel</button>
          <button onClick={()=>void confirmDeleteConversation()} disabled={!!deletingId} className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-400 disabled:opacity-60">{deletingId?<LoaderCircle size={15} className="animate-spin"/>:<Trash2 size={15}/>} {deletingId?"Deleting…":"Delete chat"}</button>
        </div>
      </section>
    </div>}
    {installHelpOpen&&<div className="tutor-dialog-backdrop tutor-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4" onClick={()=>setInstallHelpOpen(false)}>
      <section role="dialog" aria-modal="true" aria-labelledby="tutor-install-title" className="tutor-dialog tutor-install-dialog w-full max-w-sm rounded-3xl p-5 sm:p-6" onClick={event=>event.stopPropagation()}>
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] text-neutral-100"><AppWindow size={20}/></div>
        <h2 id="tutor-install-title" className="text-base font-semibold tracking-tight">Open Tutor like an app</h2>
        <p className="mt-2 text-sm leading-6 text-neutral-400">A normal browser tab always keeps its address bar. Add Tutor to your Home Screen or install it to open in a separate app window.</p>
        {installPlatform==="ios"
          ?<ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-6 text-neutral-300"><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Choose “Add to Home Screen”, then tap Add.</li></ol>
          :<ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-6 text-neutral-300"><li>Open the browser menu (⋮).</li><li>Choose “Install app” or “Add to Home screen”.</li><li>Launch Tutor from your app launcher or Home Screen.</li></ol>}
        <button onClick={()=>setInstallHelpOpen(false)} className="mt-6 w-full rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-neutral-200">Got it</button>
      </section>
    </div>}
    {settingsOpen&&<div className="tutor-dialog-backdrop tutor-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={()=>setSettingsOpen(false)}>
      <section role="dialog" aria-modal="true" aria-labelledby="tutor-settings-title" className="tutor-dialog tutor-settings-dialog max-h-[min(90svh,800px)] w-full max-w-md overflow-y-auto rounded-3xl p-5 sm:p-6" onClick={event=>event.stopPropagation()}>
        <div className="tutor-settings-header mb-5 flex items-start justify-between">
          <div><p className="mb-1 text-[10px] font-semibold uppercase tracking-[.16em] text-sky-300">Personal workspace</p><h2 id="tutor-settings-title" className="text-lg font-semibold tracking-tight">Appearance & settings</h2><p className="mt-1 text-xs text-neutral-500">Tune the chat interface for your device.</p></div>
          <button onClick={()=>setSettingsOpen(false)} className="rounded-xl p-2 text-neutral-400 hover:bg-white/[0.07]" aria-label="Close settings"><X size={18}/></button>
        </div>
        <div className="tutor-settings-section mb-4">
          <p className="tutor-settings-label mb-2 px-1 text-xs font-medium text-neutral-400">Appearance</p>
          <div className="grid grid-cols-3 gap-2">
            {(["system","light","dark"] as const).map(option=><button key={option} onClick={()=>changeTheme(option)} aria-pressed={theme===option} className="tutor-theme-choice flex flex-col items-center gap-2 rounded-xl border px-2 py-3 text-xs font-medium transition" data-selected={theme===option}>{option==="system"?<Monitor size={19}/>:option==="light"?<Sun size={19}/>:<Moon size={19}/>}<span>{option==="system"?"System":option==="light"?"Light":"Dark"}</span></button>)}
          </div>
          <p className="mt-2 px-1 text-[10px] leading-4 text-neutral-500">System follows your device. Light and dark are saved as your preference.</p>
        </div>
        <div className="tutor-settings-section space-y-2.5">
          <p className="tutor-settings-label px-1 text-xs font-medium text-neutral-400">Interface</p>
          <button className="tutor-setting-row w-full text-left" onClick={toggleCompact} aria-pressed={compactMode}>
            <span className="flex items-start gap-3"><span className="mt-0.5 text-neutral-400"><AlignJustify size={17}/></span><span><span className="block text-sm font-medium text-neutral-200">Compact chat</span><span className="mt-1 block text-xs text-neutral-500">Reduce message spacing and padding.</span></span></span>
            <span className="tutor-switch shrink-0" data-active={compactMode}><span/></span>
          </button>
          <button className="tutor-setting-row w-full text-left" onClick={toggleReduceMotion} aria-pressed={reduceMotion}>
            <span className="flex items-start gap-3"><span className="mt-0.5 text-neutral-400"><Accessibility size={17}/></span><span><span className="block text-sm font-medium text-neutral-200">Reduce motion</span><span className="mt-1 block text-xs text-neutral-500">Minimize transitions and animated effects.</span></span></span>
            <span className="tutor-switch shrink-0" data-active={reduceMotion}><span/></span>
          </button>
        </div>
        <div className="tutor-settings-section mt-5 border-t border-white/[0.07] pt-4">
          <div className="flex items-center justify-between gap-3">
            <div><p className="flex items-center gap-2 text-sm font-medium text-neutral-200"><Settings2 size={16}/> Service connections</p><p className="mt-1 text-[11px] text-neutral-500">Check the credentials and backend services used by Tutor.</p></div>
            <button disabled={healthLoading} onClick={()=>void checkServices()} className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-neutral-200 transition hover:bg-white/[0.07] disabled:opacity-50">{healthLoading?<LoaderCircle size={14} className="animate-spin"/>:<RefreshCw size={14}/>}{healthLoading?"Checking…":"Check now"}</button>
          </div>
          {healthChecks.length>0&&<div className="mt-3 space-y-2">
            {healthChecks.map(item=><div key={item.id} className="flex items-start gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
              <span className={"mt-1 h-2 w-2 shrink-0 rounded-full "+(item.status==="connected"?"bg-emerald-400":item.status==="optional"?"bg-neutral-500":item.status==="missing"?"bg-amber-400":"bg-red-400")}/>
              <div className="min-w-0 flex-1"><p className="text-xs font-medium text-neutral-200">{item.label}</p><p className="mt-1 break-words text-[11px] leading-4 text-neutral-500">{item.message}</p></div>
              <span className="shrink-0 text-[10px] uppercase tracking-wide text-neutral-500">{item.status}</span>
            </div>)}
          </div>}
          <p className="mt-2 text-[10px] leading-4 text-neutral-600">Only connection status is shown. API keys and connection strings are never returned.</p>
        </div>
        <p className="mt-4 text-[11px] leading-5 text-neutral-600">Preferences are saved in this browser. Appearance follows your selected theme.</p>
        <button onClick={()=>setSettingsOpen(false)} className="mt-5 w-full rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-neutral-200">Done</button>
      </section>
    </div>}
    {liveOpen&&<LiveVoice incognito={incognito} webSearchEnabled={webSearchEnabled} thinkingEnabled={thinkingEnabled} onClose={closeLive} onHistorySaved={refreshHistory}/>}
  </main>;
}