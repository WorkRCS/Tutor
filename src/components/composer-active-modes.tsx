"use client";

import {BrainCircuit,ImagePlus,Search,X} from "lucide-react";

type Props={
  imageMode:boolean;
  thinkingEnabled:boolean;
  webSearchEnabled:boolean;
  onDisableImage:()=>void;
  onDisableThinking:()=>void;
  onDisableSearch:()=>void;
};

/** Compact removable mode indicators beside voice typing in the composer. */
export default function ComposerActiveModes({
  imageMode,thinkingEnabled,webSearchEnabled,
  onDisableImage,onDisableThinking,onDisableSearch
}:Props){
  if(!imageMode&&!thinkingEnabled&&!webSearchEnabled)return null;

  const chip="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium leading-none transition";
  const close="flex h-5 w-5 items-center justify-center rounded-full opacity-70 transition hover:bg-black/10 hover:opacity-100 focus-visible:outline-offset-0";

  return (
    <div className="tutor-mode-chips flex min-w-0 max-w-full flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain py-1" role="group" aria-label="Active chat modes">
      {imageMode&&<span className={chip+" border-sky-400/25 bg-sky-400/10 text-sky-700 dark:text-sky-200"} title="Image creation mode is active" data-mode="image">
        <ImagePlus size={13} className="shrink-0"/>
        <span className="whitespace-nowrap">Image creation</span>
        <button type="button" onClick={onDisableImage} className={close} aria-label="Turn off image creation mode" title="Turn off image creation mode"><X size={12}/></button>
      </span>}
      {thinkingEnabled&&<span className={chip+" border-violet-400/25 bg-violet-400/10 text-violet-700 dark:text-violet-200"} title="Thinking mode is active" data-mode="thinking">
        <BrainCircuit size={13} className="shrink-0"/>
        <span className="whitespace-nowrap">Thinking</span>
        <button type="button" onClick={onDisableThinking} className={close} aria-label="Turn off Thinking mode" title="Turn off Thinking mode"><X size={12}/></button>
      </span>}
      {webSearchEnabled&&<span className={chip+" border-emerald-400/25 bg-emerald-400/10 text-emerald-700 dark:text-emerald-200"} title="Search mode is active" data-mode="search">
        <Search size={13} className="shrink-0"/>
        <span className="whitespace-nowrap">Search</span>
        <button type="button" onClick={onDisableSearch} className={close} aria-label="Turn off Search mode" title="Turn off Search mode"><X size={12}/></button>
      </span>}
    </div>
  );
}
