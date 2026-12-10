"use client";
import {useCallback,useEffect,useRef,useState,type KeyboardEvent as ReactKeyboardEvent} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {ArrowUp,AudioLines,Check,ChevronDown,ChevronRight,FileText,Globe2,Menu,MessageSquarePlus,Paperclip,Plus,Settings2,Sparkles,X,LoaderCircle} from "lucide-react";
import LiveVoice from "@/components/live-voice";
import type {ChatMessage,ChatSource} from "@/lib/types";
type HistoryItem={id:string;title:string;updatedAt?:string};
type UiMessage=ChatMessage&{pending?:boolean};
type Activity={label:string;status:string};
const suggestions=[
  {title:"Explain a complex topic",prompt:"Explain a complex topic in simple terms."},
  {title:"Explore something new",prompt:"Find something interesting happening in technology today."},
  {title:"Help me build something",prompt:"Help me plan a small web application."}
];
function sizeLabel(size:number){return size<1048576?Math.max(1,Math.round(size/1024))+" KB":(size/1048576).toFixed(1)+" MB";}
function SourceList({sources}:{sources:ChatSource[]}){
  if(!sources?.length)return null;
  return <div className="my-4 rounded-2xl border border-white/10 bg-white/[0.025] p-3">
    <div className="mb-2 flex items-center gap-2 text-xs font-medium text-neutral-300"><Globe2 size={14}/> Sources</div>
    <div className="grid gap-2 sm:grid-cols-2">
      {sources.map(source=><a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 rounded-xl border border-white/[0.07] bg-black/20 p-2.5 transition hover:bg-white/[0.06]">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-neutral-300"><Globe2 size={15}/></div>
        <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-neutral-200">{source.title}</p><p className="truncate text-[11px] text-neutral-500">{source.domain}</p></div>
        {source.status==="read"?<Check size={14} className="shrink-0 text-emerald-400"/>:source.status==="error"?<X size={14} className="shrink-0 text-red-400"/>:<span className="h-3 w-3 shrink-0 animate-spin rounded-full border border-neutral-600 border-t-white"/>}
      </a>)}
    </div>
  </div>;
}
export default function TutorChat(){
  const [messages,setMessages]=useState<UiMessage[]>([]);
  const [history,setHistory]=useState<HistoryItem[]>([]);
  const [conversationId,setConversationId]=useState("");
  const [input,setInput]=useState("");
  const [files,setFiles]=useState<File[]>([]);
  const [activities,setActivities]=useState<Activity[]>([]);
  const [busy,setBusy]=useState(false);
  const [sidebarOpen,setSidebarOpen]=useState(false);
  const [liveOpen,setLiveOpen]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(true);
  const [notice,setNotice]=useState("");
  const scrollRef=useRef<HTMLDivElement>(null);
  const textareaRef=useRef<HTMLTextAreaElement>(null);
  const fileRef=useRef<HTMLInputElement>(null);
  const refreshHistory=useCallback(async()=>{
    try{const response=await fetch("/api/conversations");if(response.ok)setHistory(await response.json());}catch{}
  },[]);
  useEffect(()=>{void refreshHistory();},[refreshHistory]);
  useEffect(()=>{scrollRef.current?.scrollTo({top:scrollRef.current.scrollHeight,behavior:"smooth"});},[messages,activities]);
  useEffect(()=>{
    const handler=(event:KeyboardEvent)=>{
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();textareaRef.current?.focus();}
      if(event.key==="Escape")setSidebarOpen(false);
    };
    window.addEventListener("keydown",handler);
    return ()=>window.removeEventListener("keydown",handler);
  },[]);
  const newChat=()=>{
    if(busy)return;
    setMessages([]);setConversationId("");setInput("");setFiles([]);setActivities([]);setNotice("");setSidebarOpen(false);textareaRef.current?.focus();
  };
  const openConversation=async(id:string)=>{
    if(busy)return;
    try{
      const response=await fetch("/api/conversations/"+id);
      if(!response.ok)throw new Error("Unable to open conversation");
      const data=await response.json();setConversationId(id);setMessages(data.messages??[]);setActivities([]);setSidebarOpen(false);
    }catch{setNotice("Conversation couldn't be opened. Check the database connection.");}
  };
  const sendMessage=async(override?:string)=>{
    const text=(override??input).trim();
    if((!text&&!files.length)||busy)return;
    const id=conversationId||crypto.randomUUID();setConversationId(id);setBusy(true);setNotice("");
    setActivities([{label:files.length?"Preparing attachments":"Thinking",status:"active"}]);
    const selected=[...files];
    const user:UiMessage={id:crypto.randomUUID(),role:"user",content:text,createdAt:new Date().toISOString(),attachments:selected.map(file=>({name:file.name,type:file.type,size:file.size}))};
    const assistant:UiMessage={id:crypto.randomUUID(),role:"assistant",content:"",createdAt:new Date().toISOString(),pending:true,sources:[]};
    setMessages(current=>[...current,user,assistant]);setInput("");setFiles([]);
    if(textareaRef.current)textareaRef.current.style.height="auto";
    try{
      const form=new FormData();form.append("message",text);form.append("conversationId",id);selected.forEach(file=>form.append("files",file));
      const response=await fetch("/api/chat",{method:"POST",body:form});
      if(!response.ok||!response.body){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Request failed.");}
      const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="";
      while(true){
        const part=await reader.read();if(part.done)break;
        buffer+=decoder.decode(part.value,{stream:true});
        const frames=buffer.split("\n\n");buffer=frames.pop()??"";
        for(const frame of frames){
          const line=frame.split("\n").find(item=>item.startsWith("data: "));
          if(!line)continue;
          const event=JSON.parse(line.slice(6));
          if(event.type==="status")setActivities(current=>[...current.slice(-3),{label:event.label,status:event.status}]);
          else if(event.type==="sources")setMessages(current=>current.map(item=>item.id===assistant.id?{...item,sources:event.sources}:item));
          else if(event.type==="token")setMessages(current=>current.map(item=>item.id===assistant.id?{...item,content:item.content+event.token}:item));
          else if(event.type==="error")throw new Error(event.message);
        }
      }
      setMessages(current=>current.map(item=>item.id===assistant.id?{...item,pending:false}:item));
      await refreshHistory();
    }catch(error){
      const message=error instanceof Error?error.message:"Something went wrong.";
      setMessages(current=>current.map(item=>item.id===assistant.id?{...item,content:message,pending:false}:item));
    }finally{setBusy(false);setActivities([]);textareaRef.current?.focus();}
  };
  const addFiles=(incoming:FileList|null)=>{
    if(!incoming)return;
    const next=files.concat(Array.from(incoming));
    if(next.length>3){setNotice("You can attach up to 3 files per message.");return;}
    const large=next.find(file=>file.size>10*1024*1024);
    if(large){setNotice(large.name+" exceeds the 10 MB file limit.");return;}
    setFiles(next);setNotice("");
  };
  const handleKeyDown=(event:ReactKeyboardEvent<HTMLTextAreaElement>)=>{
    if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();void sendMessage();}
  };
  return <main className="flex h-[100dvh] overflow-hidden bg-[#101010] text-neutral-100">
    {sidebarOpen&&<button className="fixed inset-0 z-30 bg-black/60 md:hidden" onClick={()=>setSidebarOpen(false)} aria-label="Close menu"/>}
    <aside className={"fixed inset-y-0 left-0 z-40 flex w-[278px] flex-col border-r border-white/[0.07] bg-[#151515] transition-transform md:static md:translate-x-0 "+(sidebarOpen?"translate-x-0":"-translate-x-full")}>
      <div className="flex h-16 items-center justify-between px-4">
        <button onClick={newChat} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-white/[0.05]"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-black"><span className="text-lg font-semibold">T</span></span><span className="text-[17px] font-semibold tracking-tight">Tutor</span></button>
        <button onClick={()=>setSidebarOpen(false)} className="rounded-lg p-2 text-neutral-500 hover:bg-white/[0.06] md:hidden" aria-label="Close sidebar"><X size={17}/></button>
        <button onClick={newChat} className="hidden rounded-lg p-2 text-neutral-400 hover:bg-white/[0.06] md:block" aria-label="New chat"><MessageSquarePlus size={18}/></button>
      </div>
      <div className="px-3 pt-3"><button onClick={newChat} className="flex w-full items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-3 text-sm font-medium transition hover:bg-white/[0.1]"><MessageSquarePlus size={17}/> New chat <span className="ml-auto text-[10px] text-neutral-500">⌘ K</span></button></div>
      <div className="mt-5 px-3">
        <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[.16em] text-neutral-500">Workspace</p>
        <button onClick={()=>setLiveOpen(true)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-neutral-300 hover:bg-white/[0.06]"><AudioLines size={17}/> Live conversation <span className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-400"/></button>
        <button onClick={()=>fileRef.current?.click()} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-neutral-300 hover:bg-white/[0.06]"><Paperclip size={17}/> Upload a file</button>
      </div>
      <div className="mt-6 flex min-h-0 flex-1 flex-col px-3">
        <button onClick={()=>setHistoryOpen(value=>!value)} className="flex items-center justify-between px-3 pb-2 text-[10px] font-semibold uppercase tracking-[.16em] text-neutral-500"><span>Recent chats</span>{historyOpen?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</button>
        {historyOpen&&<div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {history.map(item=><button key={item.id} onClick={()=>void openConversation(item.id)} className={"flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs transition hover:bg-white/[0.06] "+(conversationId===item.id?"bg-white/[0.07] text-white":"text-neutral-400")}><MessageSquarePlus size={14} className="shrink-0 opacity-60"/><span className="truncate">{item.title||"New chat"}</span></button>)}
          {!history.length&&<p className="px-3 py-3 text-xs text-neutral-600">Your conversations will appear here.</p>}
        </div>}
      </div>
      <div className="border-t border-white/[0.07] p-3"><div className="flex items-center gap-3 rounded-xl px-2 py-2"><div className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-700 text-xs font-semibold">T</div><div className="min-w-0 flex-1"><p className="text-xs font-medium">Tutor</p><p className="mt-0.5 text-[10px] text-neutral-500">Personal workspace</p></div><button onClick={()=>setNotice("Settings are kept minimal in this version.")} className="rounded-lg p-2 text-neutral-500 hover:bg-white/[0.06]" aria-label="Settings"><Settings2 size={16}/></button></div></div>
    </aside>
    <section className="relative flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] px-3 sm:px-5">
        <div className="flex items-center gap-2"><button onClick={()=>setSidebarOpen(true)} className="rounded-lg p-2 text-neutral-400 hover:bg-white/[0.06] md:hidden" aria-label="Open sidebar"><Menu size={18}/></button><span className="text-sm font-medium text-neutral-200">Tutor</span><ChevronDown size={14} className="text-neutral-600"/></div>
        <div className="flex items-center gap-2"><button onClick={()=>setLiveOpen(true)} className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-xs text-neutral-300 transition hover:bg-white/[0.06]"><AudioLines size={15}/><span className="hidden sm:inline">Live</span></button><button onClick={newChat} className="rounded-lg p-2 text-neutral-400 hover:bg-white/[0.06]" aria-label="New chat"><Plus size={18}/></button></div>
      </header>
      <div className="chat-scroll min-h-0 flex-1 overflow-y-auto" ref={scrollRef}>
        <div className={"mx-auto w-full max-w-3xl px-4 sm:px-6 "+(messages.length?"pb-10 pt-7":"flex min-h-full flex-col justify-center pb-20 pt-10")}>
          {!messages.length?<div className="mx-auto w-full max-w-2xl">
            <div className="mb-8 text-center"><div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]"><Sparkles size={25}/></div><h1 className="text-3xl font-semibold tracking-tight sm:text-[38px]">What can I help with?</h1><p className="mt-3 text-sm text-neutral-500">Ask anything, explore the web, or share a file.</p></div>
            <div className="grid gap-2 sm:grid-cols-3">{suggestions.map(item=><button key={item.title} onClick={()=>void sendMessage(item.prompt)} className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 text-left transition hover:border-white/20 hover:bg-white/[0.05]"><Sparkles size={17} className="mb-4 text-neutral-400"/><p className="text-xs font-medium text-neutral-200">{item.title}</p><p className="mt-1.5 text-[11px] leading-5 text-neutral-500">{item.prompt}</p></button>)}</div>
          </div>:<div className="space-y-8">
            {messages.map(item=><article key={item.id} className={item.role==="user"?"flex justify-end":"flex justify-start"}>
              <div className={"min-w-0 "+(item.role==="user"?"max-w-[88%] rounded-3xl bg-[#242424] px-4 py-3.5 sm:max-w-[82%]":"w-full max-w-full")}>
                {item.attachments&&item.attachments.length>0&&<div className="mb-3 flex flex-wrap gap-2">{item.attachments.map(file=><div key={file.name} className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs"><FileText size={15}/><span className="max-w-40 truncate">{file.name}</span></div>)}</div>}
                {item.content&&<div className={"message-content text-sm leading-7 "+(item.role==="user"?"whitespace-pre-wrap text-neutral-100":"text-neutral-200")}>{item.role==="assistant"?<ReactMarkdown remarkPlugins={[remarkGfm]}>{item.content}</ReactMarkdown>:item.content}</div>}
                {item.role==="assistant"&&item.sources&&<SourceList sources={item.sources}/>}
                {item.pending&&!item.content&&<div className="flex items-center gap-2 py-2 text-xs text-neutral-500"><span className="h-2 w-2 animate-pulse rounded-full bg-neutral-400"/> Tutor is thinking…</div>}
              </div>
            </article>)}
            {activities.length>0&&busy&&<div className="ml-1 max-w-sm rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3"><div className="space-y-2">{activities.map((activity,index)=><div key={activity.label+"-"+index} className="flex items-center gap-2 text-xs text-neutral-400"><span className={"h-2 w-2 rounded-full "+(["searching","reading","analysing"].includes(activity.status)?"animate-pulse bg-neutral-200":"bg-neutral-600")}/>{activity.label}</div>)}</div></div>}
          </div>}
        </div>
      </div>
      <div className="shrink-0 px-3 pb-3 pt-2 sm:px-6 sm:pb-5">
        <div className="mx-auto max-w-3xl">
          {notice&&<div className="mb-2 flex items-center justify-between rounded-xl border border-white/10 bg-[#1b1b1b] px-3 py-2 text-xs text-neutral-300">{notice}<button onClick={()=>setNotice("")} aria-label="Dismiss"><X size={14}/></button></div>}
          {files.length>0&&<div className="mb-2 flex flex-wrap gap-2">{files.map((file,index)=><div key={file.name+"-"+index} className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#202020] px-3 py-2 text-xs text-neutral-300"><FileText size={14}/><span className="max-w-36 truncate">{file.name}</span><span className="text-neutral-600">{sizeLabel(file.size)}</span><button onClick={()=>setFiles(current=>current.filter((_,i)=>i!==index))} className="ml-1 text-neutral-500 hover:text-white" aria-label="Remove attachment"><X size={13}/></button></div>)}</div>}
          <div className="rounded-[26px] border border-white/[0.12] bg-[#1c1c1c] p-2.5 shadow-[0_16px_50px_rgba(0,0,0,.35)] transition focus-within:border-white/20">
            <textarea ref={textareaRef} value={input} onChange={event=>setInput(event.target.value)} onKeyDown={handleKeyDown} onInput={event=>{const target=event.currentTarget;target.style.height="auto";target.style.height=Math.min(target.scrollHeight,180)+"px";}} placeholder="Message Tutor" rows={1} className="max-h-44 min-h-11 w-full resize-none bg-transparent px-3 py-3 text-sm leading-6 text-neutral-100 outline-none placeholder:text-neutral-500"/>
            <div className="flex items-center justify-between px-1 pb-0.5">
              <div className="flex items-center gap-1"><input ref={fileRef} type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf,.docx,.txt,.md,.csv" className="hidden" onChange={event=>{addFiles(event.target.files);event.target.value="";}}/><button onClick={()=>fileRef.current?.click()} disabled={busy} className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-400 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40" aria-label="Attach a file"><Paperclip size={18}/></button><span className="hidden text-[10px] text-neutral-600 sm:inline">Upload image or document</span></div>
              <div className="flex items-center gap-2"><button onClick={()=>setLiveOpen(true)} className="flex h-9 items-center gap-2 rounded-full px-3 text-xs text-neutral-400 transition hover:bg-white/[0.07] hover:text-white"><AudioLines size={16}/><span className="hidden sm:inline">Voice</span></button><button onClick={()=>void sendMessage()} disabled={busy||(!input.trim()&&!files.length)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:bg-neutral-700 disabled:text-neutral-500" aria-label="Send message">{busy?<LoaderCircle size={17} className="animate-spin"/>:<ArrowUp size={19}/>}</button></div>
            </div>
          </div>
          <p className="mt-2 text-center text-[10px] text-neutral-600">Tutor can make mistakes. Check important information.</p>
        </div>
      </div>
    </section>
    {liveOpen&&<LiveVoice onClose={()=>setLiveOpen(false)}/>}
  </main>;
}