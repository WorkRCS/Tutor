"use client";

import {ImagePlus,X} from "lucide-react";

type Props={imageMode:boolean;onDisableImage:()=>void};

export default function ComposerActiveModes({imageMode,onDisableImage}:Props){
  if(!imageMode)return null;
  return (
    <div className="tutor-mode-chips flex min-w-0 max-w-full flex-none items-center gap-1.5 overflow-x-auto overscroll-x-contain py-1" role="group" aria-label="Active chat modes" aria-live="polite">
      <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 text-[11px] font-medium leading-none text-sky-200" title="Image creation mode is active" data-mode="image">
        <ImagePlus size={13} className="shrink-0"/>
        <span className="whitespace-nowrap">Image creation</span>
        <button type="button" onClick={onDisableImage} className="flex h-5 w-5 items-center justify-center rounded-full opacity-70 transition hover:bg-black/10 hover:opacity-100 focus-visible:outline-offset-0" aria-label="Turn off image creation mode" title="Turn off image creation mode"><X size={12}/></button>
      </span>
    </div>
  );
}
