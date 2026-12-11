"use client";

import {useCallback,useRef,useState,type ChangeEvent} from "react";
import {
  BrainCircuit,ChevronRight,ImagePlus,Paperclip,Plus,Search,Settings2,X
} from "lucide-react";
import ResponsivePopover from "@/components/responsive-popover";

type Props={
  disabled:boolean;
  imageMode:boolean;
  thinkingEnabled:boolean;
  webSearchEnabled:boolean;
  onFilesSelected:(files:FileList|null)=>void;
  onCreateImage:()=>void;
  onToggleThinking:()=>void;
  onToggleWebSearch:()=>void;
};

/** Composer attachment and tool menus; state and responsive positioning stay local. */
export default function ComposerActionMenus({
  disabled,imageMode,thinkingEnabled,webSearchEnabled,
  onFilesSelected,onCreateImage,onToggleThinking,onToggleWebSearch
}:Props){
  const anchorRef=useRef<HTMLDivElement|null>(null);
  const fileInputRef=useRef<HTMLInputElement|null>(null);
  const [menu,setMenu]=useState<"add"|"tools"|null>(null);
  const closeMenu=useCallback(()=>setMenu(null),[]);

  const handleFileChange=(event:ChangeEvent<HTMLInputElement>)=>{
    onFilesSelected(event.target.files);
    event.target.value="";
    closeMenu();
  };

  const itemClass="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] text-[var(--ui-text)] transition hover:bg-[var(--ui-panel-hover)] disabled:cursor-not-allowed disabled:opacity-40";
  const iconClass="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--ui-panel-hover)] text-[var(--ui-muted)]";

  return (
    <>
      <div ref={anchorRef} className="relative shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,application/pdf,audio/*,.docx,.txt,.md,.csv"
          className="hidden"
          onChange={handleFileChange}
        />
        <button
          type="button"
          onClick={()=>setMenu(current=>current==="add"?null:"add")}
          disabled={disabled}
          aria-expanded={menu!==null}
          aria-haspopup="dialog"
          aria-controls="tutor-composer-popover"
          aria-label="Open add menu"
          title="Add files, tools or create an image"
          className={"flex h-10 w-10 items-center justify-center rounded-full transition disabled:opacity-40 "+(menu||imageMode?"bg-white/[0.09] text-white":"text-neutral-400 hover:bg-white/[0.08] hover:text-white")}
        >
          <Plus size={19}/>
        </button>
      </div>

      <ResponsivePopover
        key={menu??"closed"}
        anchorRef={anchorRef}
        open={menu!==null}
        onClose={closeMenu}
        label={menu==="tools"?"Chat tools":"Add to your message"}
      >
        {menu==="add"?(
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
              <span className="text-xs font-semibold text-[var(--ui-text)]">Add to your message</span>
              <button
                type="button"
                onClick={closeMenu}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ui-muted)] transition hover:bg-[var(--ui-panel-hover)]"
                aria-label="Close add menu"
              >
                <X size={15}/>
              </button>
            </div>
            <button
              type="button"
              onClick={()=>{closeMenu();fileInputRef.current?.click();}}
              disabled={disabled}
              className={itemClass}
            >
              <span className={iconClass}><Paperclip size={17}/></span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Photos & files</span>
                <span className="mt-0.5 block text-[10px] text-[var(--ui-subtle)]">Upload images, documents or audio</span>
              </span>
            </button>
            <button
              type="button"
              onClick={()=>setMenu("tools")}
              className={itemClass}
            >
              <span className={iconClass}><Settings2 size={17}/></span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Tools</span>
                <span className="mt-0.5 block text-[10px] text-[var(--ui-subtle)]">Thinking and web search</span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-[var(--ui-subtle)]"/>
            </button>
            <button
              type="button"
              onClick={()=>{closeMenu();onCreateImage();}}
              disabled={disabled}
              className={itemClass}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-300/10 text-sky-200"><ImagePlus size={17}/></span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Create image</span>
                <span className="mt-0.5 block text-[10px] text-[var(--ui-subtle)]">Generate a new image or edit a reference</span>
              </span>
            </button>
          </div>
        ):(
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={()=>setMenu("add")}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ui-muted)] transition hover:bg-[var(--ui-panel-hover)]"
                  aria-label="Back to add menu"
                >
                  <ChevronRight size={15} className="rotate-180"/>
                </button>
                <span className="text-xs font-semibold text-[var(--ui-text)]">Tools</span>
              </div>
              <button
                type="button"
                onClick={closeMenu}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ui-muted)] transition hover:bg-[var(--ui-panel-hover)]"
                aria-label="Close tools menu"
              >
                <X size={15}/>
              </button>
            </div>
            <button
              type="button"
              onClick={onToggleThinking}
              aria-pressed={thinkingEnabled}
              className="flex min-h-[46px] w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--ui-panel-hover)]"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className={iconClass}><BrainCircuit size={17}/></span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--ui-text)]">Thinking</span>
                  <span className="mt-0.5 block text-[10px] text-[var(--ui-subtle)]">Deeper reasoning for this chat</span>
                </span>
              </span>
              <span className="tutor-switch shrink-0" data-active={thinkingEnabled}><span/></span>
            </button>
            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearchEnabled}
              className="flex min-h-[46px] w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--ui-panel-hover)]"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className={iconClass}><Search size={17}/></span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--ui-text)]">Search</span>
                  <span className="mt-0.5 block text-[10px] text-[var(--ui-subtle)]">Allow web lookup when needed</span>
                </span>
              </span>
              <span className="tutor-switch shrink-0" data-active={webSearchEnabled}><span/></span>
            </button>
          </div>
        )}
      </ResponsivePopover>
    </>
  );
}
