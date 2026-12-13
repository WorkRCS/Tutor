"use client";

import {useCallback,useRef,useState,type ChangeEvent} from "react";
import {BrainCircuit,ImagePlus,Paperclip,Plus,X} from "lucide-react";
import ResponsivePopover from "@/components/responsive-popover";

type Props={
  disabled:boolean;
  imageMode:boolean;
  thinkingEnabled:boolean;
  onFilesSelected:(files:FileList|null)=>void;
  onCreateImage:()=>void;
  onToggleThinking:()=>void;
};

export default function ComposerActionMenus({
  disabled,imageMode,thinkingEnabled,onFilesSelected,onCreateImage,onToggleThinking
}:Props){
  const anchorRef=useRef<HTMLDivElement|null>(null);
  const fileInputRef=useRef<HTMLInputElement|null>(null);
  const [open,setOpen]=useState(false);
  const closeMenu=useCallback(()=>setOpen(false),[]);

  const handleFileChange=(event:ChangeEvent<HTMLInputElement>)=>{
    onFilesSelected(event.target.files);
    event.target.value="";
    closeMenu();
  };

  const itemClass="flex min-h-[40px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-[13px] text-[var(--ui-text)] transition hover:bg-[var(--ui-panel-hover)] disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <>
      <div className="tutor-composer-primary-tools flex shrink-0 items-center gap-1.5">
        <div ref={anchorRef} className="relative shrink-0">
          <input ref={fileInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf,audio/*,.docx,.txt,.md,.csv" className="hidden" onChange={handleFileChange}/>
          <button type="button" onClick={()=>setOpen(value=>!value)} disabled={disabled} aria-expanded={open} aria-haspopup="dialog" aria-controls="tutor-composer-popover" aria-label="Open attachments" title="Add a file or create an image" className={"flex h-9 w-9 items-center justify-center rounded-full border transition disabled:opacity-40 "+(open?"border-[var(--ui-border-strong)] bg-[var(--ui-panel-hover)] text-[var(--ui-text)]":"border-transparent text-[var(--ui-muted)] hover:border-[var(--ui-border)] hover:bg-[var(--ui-panel-soft)] hover:text-[var(--ui-text)]")}>
            <Plus size={18}/>
          </button>
        </div>
        <button type="button" onClick={onToggleThinking} disabled={disabled} aria-pressed={thinkingEnabled} title={thinkingEnabled?"Turn off Thinking":"Use deeper reasoning for this message"} className={"tutor-thinking-trigger inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition disabled:opacity-45 "+(thinkingEnabled?"is-active border-violet-400/35 bg-violet-400/12 text-violet-200":"border-[var(--ui-border)] bg-transparent text-[var(--ui-muted)] hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-panel-soft)] hover:text-[var(--ui-text)]")}>
          <BrainCircuit size={13}/><span>{thinkingEnabled?"Thinking on":"Thinking"}</span>
        </button>
        <button type="button" onClick={onCreateImage} disabled={disabled} aria-pressed={imageMode} aria-label="Create image" title={imageMode?"Image creation mode is active":"Create an image"} className={"tutor-composer-image-create inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45 "+(imageMode?"border-sky-400/35 bg-sky-400/12 text-sky-200":"border-[var(--ui-border)] bg-transparent text-[var(--ui-muted)] hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-panel-soft)] hover:text-[var(--ui-text)]")}>
          <ImagePlus size={13}/><span>Create image</span>
        </button>
      </div>

      <ResponsivePopover key={open?"add":"closed"} anchorRef={anchorRef} open={open} onClose={closeMenu} label="Add to your message">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
            <span className="text-xs font-semibold text-[var(--ui-text)]">Add to your message</span>
            <button type="button" onClick={closeMenu} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ui-muted)] transition hover:bg-[var(--ui-panel-hover)]" aria-label="Close add menu"><X size={15}/></button>
          </div>
          <button type="button" onClick={()=>{closeMenu();fileInputRef.current?.click();}} disabled={disabled} className={itemClass}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ui-panel-hover)] text-[var(--ui-muted)]"><Paperclip size={17}/></span>
            <span className="min-w-0 flex-1"><span className="block font-medium">File</span><span className="mt-0.5 block text-[10px] text-[var(--ui-subtle)]">Attach images, documents or audio</span></span>
          </button>
          <button type="button" onClick={()=>{closeMenu();onCreateImage();}} disabled={disabled} className={itemClass+" tutor-composer-menu-image"}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-300/10 text-sky-200"><ImagePlus size={17}/></span>
            <span className="min-w-0 flex-1"><span className="block font-medium">Create image</span><span className="mt-0.5 block text-[10px] text-[var(--ui-subtle)]">Generate a new image or edit a reference</span></span>
          </button>
        </div>
      </ResponsivePopover>
    </>
  );
}
