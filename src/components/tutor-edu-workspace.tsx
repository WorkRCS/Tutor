"use client";

import {useCallback,useEffect,useRef,useState,type KeyboardEvent as ReactKeyboardEvent} from "react";
import {useRouter} from "next/navigation";
import {ArrowUp,AudioLines,FilePlus2,GraduationCap,LoaderCircle,Menu,Mic,MicOff,Play,Plus,Square,X,Atom,Calculator,Globe2} from "lucide-react";
import TutorWorkspaceSidebar,{type TutorSidebarItem} from "@/components/tutor-workspace-sidebar";
import TutorEduBoard from "@/components/tutor-edu-board";
import TutorMarkdown from "@/components/tutor-markdown";
import TutorSettingsDialog from "@/components/tutor-settings-dialog";
import type {ChatMessage,ChatSource,EduBoardAction,EduBoardStep} from "@/lib/types";
import {downloadEduLessonPdf} from "@/lib/edu/pdf-export";

type ThemePreference="light"|"dark";
type EduMessage=ChatMessage&{pending?:boolean};
type LessonHistory={id:string;title:string;updatedAt?:string};
type SpeechItem={audio:string;mimeType:string;text:string;stepId?:string};

function splitNarration(value:string){
 const marker=String.fromCharCode(96).repeat(3);
 const text=value.split(marker).map((part,index)=>index%2===0?part:" ").join(" ")
  .replace(/\[([^\]]+)\]\([^)]*\)/g,"$1")
  .replace(/^\s{0,3}#{1,6}\s+/gm,"")
  .replace(/^\s*[-*+]\s+/gm,"")
  .replace(/\*\*|__|\*|_/g,"")
  .replace(/\$\$([\s\S]*?)\$\$/g," $1 ")
  .replace(/\$([^$]+)\$/g," $1 ")
  .replaceAll(String.fromCharCode(96),"")
  .replace(/\s+/g," ").trim();
 const sentences=text.match(/[^.!?।]+[.!?।]?/g)?.map(part=>part.trim()).filter(Boolean)??[];
 const output:string[]=[];let current="";
 for(const sentence of sentences){
  if(current&&current.length+sentence.length+1>420){output.push(current);current="";}
  if(sentence.length>420){for(let offset=0;offset<sentence.length;offset+=400)output.push(sentence.slice(offset,offset+400));}
  else current=[current,sentence].filter(Boolean).join(" ");
 }
 if(current)output.push(current);
 return output.slice(0,16);
}
function sizeLabel(bytes:number){return bytes<1048576?Math.max(1,Math.round(bytes/1024))+" KB":(bytes/1048576).toFixed(1)+" MB";}

type RecognitionLike={start:()=>void;stop:()=>void;onresult:((event:{results:ArrayLike<ArrayLike<{transcript:string}>&{isFinal:boolean}>})=>void)|null;onerror:((event:{error?:string})=>void)|null;onend:(()=>void)|null;continuous:boolean;interimResults:boolean;lang:string};
type RecognitionWindow=Window&{SpeechRecognition?:new()=>RecognitionLike;webkitSpeechRecognition?:new()=>RecognitionLike};

export default function TutorEduWorkspace({initialConversationId}:{initialConversationId?:string}={}){
 const router=useRouter();
 const [theme,setTheme]=useState<ThemePreference>("dark");
 const [sidebarOpen,setSidebarOpen]=useState(false);
 const [settingsOpen,setSettingsOpen]=useState(false);
 const [history,setHistory]=useState<LessonHistory[]>([]);
 const [historyLoading,setHistoryLoading]=useState(true);
 const [historyError,setHistoryError]=useState("");
 const [lessonLoading,setLessonLoading]=useState(!!initialConversationId);
 const [lessonId,setLessonId]=useState(initialConversationId??"");
 const [messages,setMessages]=useState<EduMessage[]>([]);
 const [input,setInput]=useState("");
 const [files,setFiles]=useState<File[]>([]);
 const [busy,setBusy]=useState(false);
 const [recording,setRecording]=useState(false);
 const [transcribing,setTranscribing]=useState(false);
 const [notice,setNotice]=useState("");
 const [activityLabel,setActivityLabel]=useState("Preparing your lesson…");
 const [speaking,setSpeaking]=useState(false);
 const [needsPlayGesture,setNeedsPlayGesture]=useState(false);
 const [activeBoardStepId,setActiveBoardStepId]=useState<string|null>(null);
 const [completedBoardStepIds,setCompletedBoardStepIds]=useState<string[]>([]);
 const [exportingId,setExportingId]=useState("");
 const textareaRef=useRef<HTMLTextAreaElement|null>(null);
 const uploadRef=useRef<HTMLInputElement|null>(null);
 const scrollRef=useRef<HTMLDivElement|null>(null);
 const recorderRef=useRef<MediaRecorder|null>(null);
 const streamRef=useRef<MediaStream|null>(null);
 const chunksRef=useRef<Blob[]>([]);
 const dictationBaseRef=useRef("");
 const recognitionRef=useRef<RecognitionLike|null>(null);
 const abortRef=useRef<AbortController|null>(null);
 const audioQueueRef=useRef<SpeechItem[]>([]);
 const audioBusyRef=useRef(false);
 const currentAudioRef=useRef<HTMLAudioElement|null>(null);
 const currentQuestionRefs=useRef<Record<string,HTMLDivElement|null>>({});
 const initialLoadRef=useRef("");
 const historyRequestIdRef=useRef(0);

 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{
   if(!active)return;
   try{const stored=localStorage.getItem("tutor:theme");if(stored==="light"||stored==="dark")setTheme(stored);}catch{}
   const desktop=window.matchMedia("(min-width: 1024px)").matches;
   let open=desktop;
   if(desktop){try{const saved=localStorage.getItem("tutor:desktop-sidebar");if(saved==="closed")open=false;else if(saved==="open")open=true;}catch{}}
   setSidebarOpen(open);
  });
  return()=>{active=false;};
 },[]);
 useEffect(()=>{
  const root=document.documentElement;
  root.dataset.theme=theme;root.dataset.themePreference=theme;root.style.colorScheme=theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content",theme==="light"?"#f4f6fb":"#0b0d10");
  try{localStorage.setItem("tutor:theme",theme);}catch{}
 },[theme]);
 const changeTheme=(value:ThemePreference)=>setTheme(value);

 const refreshHistory=useCallback(async()=>{
  const requestId=++historyRequestIdRef.current;
  setHistoryLoading(true);setHistoryError("");
  try{
   const response=await fetch("/api/edu/conversations",{cache:"no-store"});
   const data:unknown=await response.json().catch(()=>({}));
   if(!response.ok){
    const message=data&&typeof data==="object"&&"error" in data?String(data.error):"Lesson history could not be loaded.";
    throw new Error(message);
   }
   if(!Array.isArray(data))throw new Error("Lesson history returned an invalid response.");
   if(requestId===historyRequestIdRef.current)setHistory(data as LessonHistory[]);
  }catch(error){
   if(requestId===historyRequestIdRef.current)setHistoryError(error instanceof Error?error.message:"Lesson history could not be loaded.");
  }finally{
   if(requestId===historyRequestIdRef.current)setHistoryLoading(false);
  }
 },[]);
 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{if(active)void refreshHistory();});
  return()=>{active=false;};
 },[refreshHistory]);
 useEffect(()=>{
  let active=true;
  const id=initialConversationId??"";
  if(initialLoadRef.current!==id){
   initialLoadRef.current=id;
   const controller=new AbortController();
   queueMicrotask(()=>{
    if(!active)return;
    setLessonId(id);
    if(!id){
     setLessonLoading(false);setMessages([]);setInput("");setFiles([]);setNotice("");
     return;
    }
    setLessonLoading(true);setMessages([]);setNotice("");
    void (async()=>{
     try{
      const response=await fetch("/api/edu/conversations/"+encodeURIComponent(id),{cache:"no-store",signal:controller.signal});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||"Lesson could not be loaded.");
      if(active&&!controller.signal.aborted){
       setMessages(Array.isArray(data.messages)?data.messages:[]);
      }
     }catch(error){
      if(active&&!controller.signal.aborted)setNotice(error instanceof Error?error.message:"Lesson could not be loaded.");
     }finally{
      if(active&&!controller.signal.aborted)setLessonLoading(false);
     }
    })();
   });
   return()=>{active=false;controller.abort();};
  }
  return()=>{active=false;};
 },[initialConversationId]);
 useEffect(()=>()=>{abortRef.current?.abort();recognitionRef.current?.stop();recorderRef.current?.stop();streamRef.current?.getTracks().forEach(track=>track.stop());currentAudioRef.current?.pause();},[]);
 useEffect(()=>{
  const element=textareaRef.current;if(!element)return;
  element.style.height="auto";element.style.height=Math.min(element.scrollHeight,112)+"px";
 },[input]);
 useEffect(()=>{
  const element=scrollRef.current;if(element)element.scrollTo({top:element.scrollHeight,behavior:"smooth"});
 },[messages.length]);

 const stopAudio=useCallback(()=>{
  audioQueueRef.current=[];audioBusyRef.current=false;
  if(currentAudioRef.current){currentAudioRef.current.pause();currentAudioRef.current.src="";currentAudioRef.current=null;}
  
  setSpeaking(false);setNeedsPlayGesture(false);setActiveBoardStepId(null);
 },[]);
 const playNextAudio=useCallback(()=>{
  if(audioBusyRef.current||!audioQueueRef.current.length)return;
  const item=audioQueueRef.current.shift();if(!item)return;
  if(!item.audio){
   setNotice("Gemini teacher voice is unavailable for this step. No device voice was substituted; the written lesson remains available.");
   if(item.stepId)setCompletedBoardStepIds(current=>current.includes(item.stepId!)?current:[...current,item.stepId!]);
   setActiveBoardStepId(null);playNextAudio();return;
  }
  const player=new Audio("data:"+(item.mimeType||"audio/wav")+";base64,"+item.audio);
  player.preload="auto";currentAudioRef.current=player;
  let finished=false;
  const playbackFailed=()=>{
   if(finished)return;
   finished=true;audioBusyRef.current=false;currentAudioRef.current=null;setSpeaking(false);
   setNotice("Gemini narration audio could not be played on this device. No browser voice was substituted.");
   if(item.stepId){setCompletedBoardStepIds(current=>current.includes(item.stepId!)?current:[...current,item.stepId!]);setActiveBoardStepId(null);}
   playNextAudio();
  };
  player.onplay=()=>{audioBusyRef.current=true;setSpeaking(true);setNeedsPlayGesture(false);if(item.stepId)setActiveBoardStepId(item.stepId);};
  player.onended=()=>{
   if(finished)return;
   finished=true;audioBusyRef.current=false;currentAudioRef.current=null;setSpeaking(false);
   if(item.stepId){setCompletedBoardStepIds(current=>current.includes(item.stepId!)?current:[...current,item.stepId!]);setActiveBoardStepId(null);}
   playNextAudio();
  };
  player.onerror=playbackFailed;
  void player.play().then(()=>{if(!finished){audioBusyRef.current=true;setSpeaking(true);}}).catch(playbackFailed);
 },[]);
 const enqueueAudio=useCallback((item:SpeechItem)=>{
  audioQueueRef.current.push(item);playNextAudio();
 },[playNextAudio]);

 const newLesson=()=>{
  if(busy)return;
  stopAudio();abortRef.current?.abort();setLessonId("");setMessages([]);setInput("");setFiles([]);setNotice("");
  initialLoadRef.current="";
  router.replace("/edu",{scroll:false});
  setSidebarOpen(false);textareaRef.current?.focus();
 };
 const selectLesson=(id:string)=>{
  if(busy||id===lessonId)return;
  stopAudio();abortRef.current?.abort();
  setSidebarOpen(false);router.push("/edu/"+encodeURIComponent(id),{scroll:false});
 };
 const deleteLesson=async(id:string)=>{
  if(busy)return;
  try{
   const response=await fetch("/api/edu/conversations/"+encodeURIComponent(id),{method:"DELETE"});
   if(!response.ok)throw new Error("Lesson could not be deleted.");
   setHistory(current=>current.filter(item=>item.id!==id));
   if(id===lessonId)newLesson();
  }catch(error){setNotice(error instanceof Error?error.message:"Lesson could not be deleted.");}
 };
 const onWorkspaceChange=(mode:"chat"|"code"|"edu")=>{
  if(mode==="edu")return;
  stopAudio();
  router.push(mode==="code"?"/?mode=code":"/",{scroll:false});
 };
 const toggleSidebar=()=>{
  setSidebarOpen(value=>{
   const next=!value;
   if(window.matchMedia("(min-width: 1024px)").matches){try{localStorage.setItem("tutor:desktop-sidebar",next?"open":"closed");}catch{}}
   return next;
  });
 };

 const addFiles=(incoming:FileList|null)=>{
  if(!incoming?.length)return;
  const next=[...files,...Array.from(incoming)];
  if(next.length>3){setNotice("Attach up to 3 reference files per lesson.");return;}
  const large=next.find(file=>file.size>10*1024*1024);
  if(large){setNotice(large.name+" exceeds the 10 MB file limit.");return;}
  setFiles(next);setNotice("");
 };

 const startDictation=async()=>{
  if(recording){recognitionRef.current?.stop();recognitionRef.current=null;recorderRef.current?.stop();setNotice("Finishing your Whisper transcription…");return;}
  if(transcribing||busy)return;
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   streamRef.current=stream;chunksRef.current=[];dictationBaseRef.current=input.trimEnd();
   const Recognition=(window as RecognitionWindow).SpeechRecognition||(window as RecognitionWindow).webkitSpeechRecognition;
   if(Recognition){
    try{
     const recognition=new Recognition();recognition.continuous=true;recognition.interimResults=true;recognition.lang=navigator.language||"en-US";
     recognition.onresult=event=>{
      const finalParts:string[]=[],interimParts:string[]=[];
      for(let index=0;index<event.results.length;index++){
       const result=event.results[index],text=result?.[0]?.transcript?.trim();if(!text)continue;
       (result.isFinal?finalParts:interimParts).push(text);
      }
      const base=dictationBaseRef.current,live=[...finalParts,...interimParts].join(" ").trim();
      setInput([base,live].filter(Boolean).join(base&&live?" ":""));
     };
     recognition.onerror=()=>undefined;recognition.start();recognitionRef.current=recognition;
    }catch{recognitionRef.current=null;}
   }
   const mime=["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
   const recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);recorderRef.current=recorder;
   recorder.ondataavailable=event=>{if(event.data.size)chunksRef.current.push(event.data);};
   recorder.onstop=async()=>{
    setRecording(false);recognitionRef.current?.stop();recognitionRef.current=null;
    stream.getTracks().forEach(track=>track.stop());streamRef.current=null;
    const blob=new Blob(chunksRef.current,{type:recorder.mimeType||"audio/webm"});chunksRef.current=[];
    if(!blob.size)return;
    setTranscribing(true);
    try{
     const form=new FormData();form.append("audio",blob,"edu-voice."+(blob.type.includes("mp4")?"mp4":"webm"));
     const response=await fetch("/api/transcribe",{method:"POST",body:form});
     const data=await response.json();if(!response.ok)throw new Error(data.error||"Whisper transcription failed.");
     const base=dictationBaseRef.current,text=String(data.text??"").trim();
     setInput([base,text].filter(Boolean).join(base&&text?" ":""));
     setNotice("Transcript ready. Review it, then send your question.");textareaRef.current?.focus();
    }catch(error){setNotice(error instanceof Error?error.message:"Voice transcription failed.");}
    finally{setTranscribing(false);dictationBaseRef.current="";}
   };
   recorder.start();setRecording(true);setNotice("Listening… speak naturally. Your speech will be converted to editable text.");
  }catch(error){setNotice(error instanceof Error?error.message:"Microphone permission was not granted.");}
 };
 const handleKeyDown=(event:ReactKeyboardEvent<HTMLTextAreaElement>)=>{
  if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void sendLesson();}
 };

 async function sendLesson(override?:string){
  const question=(override??input).trim();
  if((!question&&!files.length)||busy)return;
  stopAudio();setNotice("");setActivityLabel("Understanding your question…");setCompletedBoardStepIds([]);setBusy(true);
  const id=lessonId||crypto.randomUUID();
  if(!lessonId){
   setLessonId(id);initialLoadRef.current=id;
   window.history.replaceState({...window.history.state,tutorEduLessonId:id},"","/edu/"+encodeURIComponent(id));
  }
  const abort=new AbortController();abortRef.current=abort;
  const selectedFiles=[...files];
  const userId=crypto.randomUUID(),assistantId=crypto.randomUUID();
  const user:EduMessage={id:userId,role:"user",content:question,createdAt:new Date().toISOString(),attachments:selectedFiles.map(file=>({name:file.name,type:file.type,size:file.size}))};
  const assistant:EduMessage={id:assistantId,role:"assistant",content:"",createdAt:new Date().toISOString(),pending:true,edu:{boardActions:[],boardSteps:[]}};
  setMessages(current=>[...current,user,assistant]);setInput("");setFiles([]);
  if(textareaRef.current)textareaRef.current.style.height="auto";
  try{
   const form=new FormData();form.set("message",question);form.set("conversationId",id);form.set("workspace","edu");form.set("incognito","false");form.set("thinking","false");
   selectedFiles.forEach(file=>form.append("files",file));
   const response=await fetch("/api/chat",{method:"POST",body:form,signal:abort.signal});
   if(!response.ok||!response.body){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Tutor Edu could not start this lesson.");}
   const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="";
   const processFrame=(frame:string)=>{
    for(const line of frame.split(/\r?\n/).filter(value=>value.startsWith("data:"))){
     const raw=line.slice(5).trim();if(!raw)continue;
     const event=JSON.parse(raw);
     if(event.type==="status"){setActivityLabel(String(event.label??event.status??"Working through the lesson"));continue;}
     if(event.type==="token"){
      const token=String(event.token??"");setMessages(current=>current.map(item=>item.id===assistantId?{...item,content:item.content+token}:item));continue;
     }
     if(event.type==="board_step"){
      const step=event.step as EduBoardStep;
      setMessages(current=>current.map(item=>item.id===assistantId?{...item,edu:{...(item.edu??{}),boardSteps:[...(item.edu?.boardSteps??[]),step],boardActions:[...(item.edu?.boardActions??[]),...(step.actions??[])]}}:item));
      continue;
     }
     if(event.type==="board"){
      const action=event.action as EduBoardAction;
      setMessages(current=>current.map(item=>item.id===assistantId?{...item,edu:{...(item.edu??{}),boardActions:[...(item.edu?.boardActions??[]),action]}}:item));
      continue;
     }
     if(event.type==="audio"){
      enqueueAudio({audio:String(event.audio??""),mimeType:String(event.mimeType??"audio/wav"),text:String(event.text??""),stepId:typeof event.stepId==="string"?event.stepId:undefined});continue;
     }
     if(event.type==="sources"){
      setMessages(current=>current.map(item=>item.id===assistantId?{...item,sources:(event.sources??[]) as ChatSource[]}:item));continue;
     }
     if(event.type==="reset"){
      stopAudio();setCompletedBoardStepIds([]);setMessages(current=>current.map(item=>item.id===assistantId?{...item,content:"",edu:{boardActions:[],boardSteps:[]},sources:[]}:item));continue;
     }
     if(event.type==="voice-error"){const stepId=typeof event.stepId==="string"?event.stepId:"";if(stepId){setCompletedBoardStepIds(current=>current.includes(stepId)?current:[...current,stepId]);setActiveBoardStepId(null);}setNotice(String(event.message??"Gemini teacher voice is unavailable. No device voice was substituted."));continue;}
     if(event.type==="warning"){setNotice(String(event.message??""));continue;}
     if(event.type==="done"){setMessages(current=>current.map(item=>item.id===assistantId?{...item,pending:false}:item));}
    }
   };
   while(true){
    const part=await reader.read();if(part.done)break;
    buffer+=decoder.decode(part.value,{stream:true});
    const frames=buffer.split(/\r?\n\r?\n/);buffer=frames.pop()??"";
    for(const frame of frames)processFrame(frame);
   }
   buffer+=decoder.decode();if(buffer.trim())processFrame(buffer);
   setMessages(current=>current.map(item=>item.id===assistantId?{...item,pending:false}:item));
   void refreshHistory();
  }catch(error){
   if(abort.signal.aborted)return;
   setNotice(error instanceof Error?error.message:"Tutor Edu could not complete this lesson.");
   setMessages(current=>current.filter(item=>item.id!==assistantId));
  }finally{
   if(abortRef.current===abort)abortRef.current=null;
   setBusy(false);
  }
 }

 const stopLesson=()=>{abortRef.current?.abort();stopAudio();setBusy(false);};

 return <main className="tutor-app tutor-edu-app flex h-[100svh] min-w-0 overflow-hidden" data-theme={theme}>
  <TutorWorkspaceSidebar mode="edu" expanded={sidebarOpen} items={history.map(item=>({id:item.id,title:item.title||"New lesson",meta:item.updatedAt?new Date(item.updatedAt).toLocaleDateString():""} as TutorSidebarItem))} historyLoading={historyLoading} historyError={historyError} onRetryHistory={()=>void refreshHistory()} selectedId={lessonId} onToggle={toggleSidebar} onModeChange={onWorkspaceChange} onNew={newLesson} onSelect={selectLesson} onDelete={id=>void deleteLesson(id)} onSettings={()=>setSettingsOpen(true)}/>
  <section className="tutor-edu-main relative flex min-w-0 flex-1 flex-col">
   <button type="button" onClick={()=>setSidebarOpen(true)} className="tutor-edu-sidebar-trigger lg:hidden" aria-label="Open lesson history" title="Open lesson history"><Menu size={18}/></button>
   <div className="tutor-edu-scroll min-h-0 flex-1 overflow-y-auto" ref={scrollRef}>
    <div className="tutor-edu-content mx-auto w-full max-w-none px-3 pb-12 pt-16 sm:px-6 lg:px-8 lg:pt-8 xl:px-10">
     {lessonLoading?<div className="tutor-edu-welcome mx-auto max-w-3xl" role="status"><div className="tutor-edu-writing"><LoaderCircle size={16} className="animate-spin"/> Loading your saved lesson…</div></div>:!messages.length?<section className="tutor-edu-welcome mx-auto max-w-3xl">
       <div className="tutor-edu-welcome-icon"><GraduationCap size={28}/></div>
       <h1>What would you like to learn today?</h1>
       <p className="tutor-edu-welcome-copy">Ask a question, use your microphone, or upload a page from a book. You’ll get a step-by-step explanation with diagrams when useful.</p>
       <div className="tutor-edu-subject-grid">
        <button type="button" onClick={()=>setInput("Explain Newton's second law of motion with a force diagram.")}><Atom size={18}/><span><b>Physics</b><small>Forces, motion and diagrams</small></span></button>
        <button type="button" onClick={()=>setInput("Explain atomic structure and draw protons, neutrons and electrons.")}><Atom size={18}/><span><b>Chemistry</b><small>Atoms, bonds and reactions</small></span></button>
        <button type="button" onClick={()=>setInput("Teach me how to solve quadratic equations step by step.")}><Calculator size={18}/><span><b>Mathematics</b><small>Equations, graphs and proofs</small></span></button>
        <button type="button" onClick={()=>setInput("Explain the water cycle with a labelled diagram.")}><Globe2 size={18}/><span><b>Geography & Science</b><small>Maps, systems and processes</small></span></button>
       </div>
      </section>:<div className="tutor-edu-message-list space-y-7">
       {messages.map((item,index)=>{
        const previousUser=messages.slice(0,index).reverse().find(message=>message.role==="user");
        const previousQuestion=previousUser?.content.trim()||previousUser?.attachments?.map(file=>file.name).join(", ")||"";
        const attachments=item.attachments??[];
        return <article key={item.id} className={"tutor-edu-message "+(item.role==="user"?"is-question":"is-answer")}>
         {item.role==="user"
          ?<div className="tutor-edu-question-bubble"><p>{item.content||"Please explain the attached file."}</p>{attachments.length>0&&<div className="tutor-edu-attachment-list">{attachments.map((attachment,attachmentIndex)=><span key={attachment.name+attachmentIndex}><FilePlus2 size={13}/>{attachment.name}</span>)}</div>}</div>
          :<div className="tutor-edu-answer-wrap">
            <div className="tutor-edu-answer-body" id={"edu-answer-"+item.id} ref={element=>{currentQuestionRefs.current[item.id]=element;}}>
             {!item.pending&&item.content?<div className="tutor-edu-markdown"><TutorMarkdown content={item.content} sources={item.sources}/></div>:item.pending&&!item.edu?.boardSteps?.length?<div className="tutor-edu-writing"><LoaderCircle size={15} className="animate-spin"/> Preparing your lesson and teaching canvas…</div>:null}
             {(item.edu?.boardSteps?.length||item.edu?.boardActions?.length||item.pending)&&<TutorEduBoard steps={item.edu?.boardSteps??[]} actions={item.edu?.boardActions??[]} activeStepId={activeBoardStepId} completedStepIds={completedBoardStepIds} drawing={!!item.pending&&busy||speaking||needsPlayGesture||audioQueueRef.current.length>0} downloading={exportingId===item.id} onDownload={()=>void (async()=>{
              const element=currentQuestionRefs.current[item.id];if(!element)return;
              setExportingId(item.id);setNotice("");
              try{await downloadEduLessonPdf({question:previousQuestion||"Please explain the uploaded material.",answerElement:element,title:history.find(entry=>entry.id===lessonId)?.title||"Tutor Edu Lesson"});setNotice("Full lesson PDF downloaded.");}
              catch(error){setNotice(error instanceof Error?error.message:"Canvas PDF could not be generated.");}
              finally{setExportingId("");}
             })()} title="Lesson notebook"/>}
             {!!item.sources?.length&&<div className="tutor-edu-sources"><b>References</b>{item.sources.map((source,sourceIndex)=><a key={source.url} href={source.url} target="_blank" rel="noreferrer" aria-label={"Reference "+(sourceIndex+1)+": "+(source.title||source.domain)}><span>{sourceIndex+1}</span>{source.title||source.domain}</a>)}</div>}
            </div>
           </div>}
        </article>;
       })}
      </div>}
    </div>
   </div>

   {notice&&<div className="tutor-edu-notice" role="status">{notice}<button type="button" onClick={()=>setNotice("")} aria-label="Dismiss notice"><X size={14}/></button></div>}
  {busy&&<div className="tutor-edu-progress" role="status" aria-live="polite"><LoaderCircle size={13} className="animate-spin"/><span>{activityLabel}</span></div>}
   {(speaking||needsPlayGesture)&&<div className="tutor-edu-audio-bar" role="status" aria-live="polite">
    <AudioLines size={15}/>
    <span>{needsPlayGesture?"Audio needs one tap to start":"Your teacher is explaining the notebook…"}</span>
    {needsPlayGesture&&<button type="button" onClick={playNextAudio} aria-label="Play teacher narration"><Play size={14}/></button>}
   </div>}

   <div className="tutor-edu-composer-dock">
    <div className="tutor-edu-composer">
     {files.length>0&&<div className="tutor-edu-file-preview">{files.map((file,index)=><span key={file.name+file.lastModified+index}><FilePlus2 size={13}/>{file.name}<small>{sizeLabel(file.size)}</small><button type="button" onClick={()=>setFiles(current=>current.filter((_,i)=>i!==index))} aria-label={"Remove "+file.name}><X size={12}/></button></span>)}</div>}
     {recording&&<div className="tutor-edu-recording"><span/>Listening — speak your question naturally</div>}
     {transcribing&&<div className="tutor-edu-transcribing"><LoaderCircle size={13} className="animate-spin"/>Converting speech to text with Whisper…</div>}
     <textarea ref={textareaRef} value={input} onChange={event=>setInput(event.target.value)} onKeyDown={handleKeyDown} rows={1} maxLength={12000} aria-label="Ask your teacher" aria-describedby="tutor-edu-input-hint" enterKeyHint="send" autoComplete="off" autoCorrect="on" spellCheck placeholder="Ask your teacher anything…" className="tutor-edu-input"/>
     <div className="tutor-edu-composer-toolbar">
      <div className="flex min-w-0 items-center gap-1.5">
       <input ref={uploadRef} type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,.txt,.md,.csv" className="hidden" onChange={event=>{addFiles(event.target.files);event.target.value="";}}/>
       <button type="button" className="tutor-edu-tool" onClick={()=>uploadRef.current?.click()} disabled={busy} title="Attach a question or study file" aria-label="Attach a question or study file"><Plus size={17}/></button>
       <button type="button" className={"tutor-edu-tool"+(recording?" is-recording":"")} onClick={()=>void startDictation()} disabled={busy||transcribing} aria-label={recording?"Stop voice input":"Speak your question"} title={recording?"Finish voice input":"Speak your question"}>{recording?<MicOff size={17}/>:transcribing?<LoaderCircle size={16} className="animate-spin"/>:<Mic size={17}/>}</button>
      </div>
      <span className="tutor-edu-composer-hint" id="tutor-edu-input-hint">Enter to send · Shift + Enter for a new line</span>
      <button type="button" className="tutor-edu-send" onClick={()=>busy?stopLesson():void sendLesson()} disabled={!busy&&!input.trim()&&!files.length} aria-label={busy?"Stop lesson":"Send question"} title={busy?"Stop lesson":"Send question"}>{busy?<Square size={13} fill="currentColor"/>:<ArrowUp size={18}/>}</button>
     </div>
    </div>
    <p className="tutor-edu-composer-disclaimer">Tutor Edu can make mistakes. Check important academic work.</p>
   </div>
  </section>
  {settingsOpen&&<TutorSettingsDialog theme={theme} onChangeTheme={changeTheme} onClose={()=>setSettingsOpen(false)}/>}
 </main>;
}
