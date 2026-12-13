"use client";

import {useEffect,useRef,useState} from "react";
import {Check,ChevronDown,ChevronRight,Code2,GraduationCap,History,MessageSquarePlus,PanelLeftClose,PanelLeftOpen,Settings2,Sparkles,Trash2} from "lucide-react";

export type TutorSidebarItem={id:string;title:string;meta?:string;status?:string};
type Props={
 mode:"chat"|"code"|"edu";
 expanded:boolean;
 items:TutorSidebarItem[];
 historyLoading?:boolean;
 historyError?:string;
 onRetryHistory?:()=>void;
 selectedId?:string;
 onToggle:()=>void;
 onModeChange:(mode:"chat"|"code"|"edu")=>void;
 onNew:()=>void;
 onSelect:(id:string)=>void;
 onDelete?:(id:string)=>void;
 onSettings:()=>void;
};

export default function TutorWorkspaceSidebar({mode,expanded,items,historyLoading=false,historyError="",onRetryHistory,selectedId,onToggle,onModeChange,onNew,onSelect,onDelete,onSettings}:Props){
 const [modeMenuOpen,setModeMenuOpen]=useState(false);
 const modeTriggerRef=useRef<HTMLButtonElement|null>(null);
 const modeMenuRef=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{
  if(!modeMenuOpen)return;
  const onPointerDown=(event:PointerEvent)=>{
   const target=event.target;
   if(!(target instanceof Node))return;
   if(modeTriggerRef.current?.contains(target)||modeMenuRef.current?.contains(target))return;
   setModeMenuOpen(false);
  };
  const onKeyDown=(event:KeyboardEvent)=>{
   if(event.key!=="Escape")return;
   event.preventDefault();
   setModeMenuOpen(false);
   modeTriggerRef.current?.focus({preventScroll:true});
  };
  const frame=requestAnimationFrame(()=>modeMenuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]')?.focus({preventScroll:true}));
  document.addEventListener("pointerdown",onPointerDown);
  document.addEventListener("keydown",onKeyDown);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener("pointerdown",onPointerDown);document.removeEventListener("keydown",onKeyDown);};
 },[modeMenuOpen]);
 const title=mode==="chat"?"Recent chats":mode==="edu"?"Recent lessons":"Recent tasks";
 const newLabel=mode==="chat"?"New chat":mode==="edu"?"New lesson":"New task";
 return <>
  {expanded&&<button type="button" className="workspace-sidebar-backdrop" onClick={onToggle} aria-label="Close sidebar"/>}
  <aside className="workspace-sidebar" data-expanded={expanded} data-mode={mode} aria-label={mode==="chat"?"Tutor conversation sidebar":mode==="edu"?"Tutor Edu lesson sidebar":"Tutor X task sidebar"}>
   <div className="workspace-sidebar-top">
    <div className="workspace-sidebar-mode">
     <button ref={modeTriggerRef} type="button" onClick={()=>setModeMenuOpen(value=>!value)} aria-expanded={modeMenuOpen} aria-controls="workspace-mode-menu" aria-haspopup="menu" className="workspace-sidebar-brand" aria-label="Choose workspace" title="Choose workspace">
      <span className="workspace-sidebar-mark">T</span>
      {expanded&&<><span className="workspace-sidebar-brand-label">{mode==="chat"?"Tutor":mode==="edu"?"Tutor Edu":"Tutor X"}</span><ChevronDown size={14}/></>}
     </button>
     {modeMenuOpen&&<div ref={modeMenuRef} id="workspace-mode-menu" role="menu" aria-label="Choose workspace" className="workspace-sidebar-menu">
      <button type="button" role="menuitem" onClick={()=>{onModeChange("chat");setModeMenuOpen(false);}} aria-current={mode==="chat"?"page":undefined}>
       <span className="workspace-sidebar-menu-icon is-chat"><Sparkles size={16}/></span><span><b>Tutor</b><small>Chat and learning</small></span>{mode==="chat"?<Check size={14}/>:<ChevronRight size={14}/>}
      </button>
      <button type="button" role="menuitem" onClick={()=>{onModeChange("code");setModeMenuOpen(false);}} aria-current={mode==="code"?"page":undefined}>
       <span className="workspace-sidebar-menu-icon is-code"><Code2 size={16}/></span><span><b>Tutor X</b><small>Agentic code workspace</small></span>{mode==="code"?<Check size={14}/>:<ChevronRight size={14}/>}
      </button>
      <button type="button" role="menuitem" onClick={()=>{onModeChange("edu");setModeMenuOpen(false);}} aria-current={mode==="edu"?"page":undefined}>
       <span className="workspace-sidebar-menu-icon is-edu"><GraduationCap size={16}/></span><span><b>Tutor Edu</b><small>Lessons and practice</small></span>{mode==="edu"?<Check size={14}/>:<ChevronRight size={14}/>}
      </button>
     </div>}
    </div>
    <button type="button" onClick={onToggle} className="workspace-sidebar-toggle" aria-label={expanded?"Collapse sidebar":"Expand sidebar"} title={expanded?"Collapse sidebar":"Expand sidebar"}>
     {expanded?<PanelLeftClose size={18}/>:<PanelLeftOpen size={18}/>}
    </button>
   </div>
   <div className="workspace-sidebar-new-wrap">
    <button type="button" onClick={onNew} className="workspace-sidebar-new" aria-label={newLabel} title={newLabel}>
     <MessageSquarePlus size={17}/>{expanded&&<span>{newLabel}</span>}
    </button>
   </div>
   <div className="workspace-sidebar-history">
    {expanded&&<p className="workspace-sidebar-heading">{title}</p>}
    <div className="workspace-sidebar-list">
     {items.map(item=><div key={item.id} className={"workspace-sidebar-item"+(selectedId===item.id?" is-active":"")}>
      <button type="button" onClick={()=>onSelect(item.id)} title={item.title} aria-current={selectedId===item.id?"page":undefined}>
       {mode==="chat"?<MessageSquarePlus size={14}/>:mode==="edu"?<GraduationCap size={14}/>:<History size={14}/>}
       {expanded&&<span className="workspace-sidebar-item-copy"><span className="workspace-sidebar-item-title">{item.title||newLabel}</span>{item.meta&&<span className="workspace-sidebar-item-meta">{item.meta}</span>}</span>}
      </button>
      {expanded&&onDelete&&<button type="button" className="workspace-sidebar-delete" onClick={()=>onDelete(item.id)} aria-label={"Delete "+item.title} title="Delete item"><Trash2 size={13}/></button>}
     </div>)}
      {expanded&&historyLoading&&!items.length&&<p className="workspace-sidebar-empty" role="status">Loading {mode==="chat"?"conversations":mode==="edu"?"lessons":"coding tasks"}…</p>}
      {expanded&&historyError&&<div className="workspace-sidebar-history-error" role="alert"><p>{historyError}</p>{onRetryHistory&&<button type="button" onClick={onRetryHistory} disabled={historyLoading}>Retry</button>}</div>}
      {expanded&&!historyLoading&&!historyError&&!items.length&&<p className="workspace-sidebar-empty">{mode==="chat"?"Your conversations will appear here.":mode==="edu"?"Your lessons will appear here.":"Your coding tasks will appear here."}</p>}
    </div>
   </div>
   <div className="workspace-sidebar-footer">
    <button type="button" onClick={onSettings} title="Settings" aria-label="Settings">
     <Settings2 size={17}/>{expanded&&<span>Settings</span>}
    </button>
    {expanded&&<p>Personal workspace · {mode==="chat"?"Tutor":mode==="edu"?"Tutor Edu":"Tutor X"}</p>}
   </div>
  </aside>
 </>;
}
