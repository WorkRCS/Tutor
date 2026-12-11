"use client";

import {createPortal} from "react-dom";
import {useEffect,useRef,useState,type ReactNode,type RefObject} from "react";

type PopoverPosition={
  top:number;
  left:number;
  width:number;
  maxHeight:number;
  origin:"bottom left"|"top left";
};

type ResponsivePopoverProps<T extends HTMLElement>={
  anchorRef:RefObject<T|null>;
  open:boolean;
  onClose:()=>void;
  label:string;
  children:ReactNode;
};

/**
 * Viewport-anchored popover. Rendering in document.body avoids clipping from
 * scroll containers, transformed parents and the fixed composer dock.
 */
export default function ResponsivePopover<T extends HTMLElement>({
  anchorRef,open,onClose,label,children
}:ResponsivePopoverProps<T>){
  const panelRef=useRef<HTMLDivElement|null>(null);
  const [position,setPosition]=useState<PopoverPosition|null>(null);
  const positioned=position!==null;

  useEffect(()=>{
    if(!open||!positioned)return;
    const frame=requestAnimationFrame(()=>{
      panelRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({preventScroll:true});
    });
    return()=>cancelAnimationFrame(frame);
  },[open,positioned]);

  useEffect(()=>{
    if(!open)return;

    let frame=0;
    const update=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const anchor=anchorRef.current;
        const panel=panelRef.current;
        if(!anchor||!panel)return;

        const rect=anchor.getBoundingClientRect();
        const viewport=window.visualViewport;
        const viewportWidth=viewport?.width??document.documentElement.clientWidth??window.innerWidth;
        const viewportHeight=viewport?.height??window.innerHeight;
        const viewportLeft=viewport?.offsetLeft??0;
        const viewportTop=viewport?.offsetTop??0;
        const margin=10;
        const gap=9;
        const width=Math.max(160,Math.min(248,viewportWidth-margin*2));
        const minLeft=viewportLeft+margin;
        const maxLeft=viewportLeft+viewportWidth-width-margin;
        const left=Math.max(minLeft,Math.min(rect.left,maxLeft));
        const minTop=viewportTop+margin;
        const maxBottom=viewportTop+viewportHeight-margin;
        const spaceAbove=Math.max(0,rect.top-minTop-gap);
        const spaceBelow=Math.max(0,maxBottom-rect.bottom-gap);
        const openAbove=spaceAbove>=spaceBelow||spaceBelow<220;
        const available=Math.max(120,openAbove?spaceAbove:spaceBelow);
        const maxHeight=Math.min(340,available);
        const panelHeight=Math.min(panel.scrollHeight||260,maxHeight);
        const top=openAbove
          ?Math.max(minTop,rect.top-gap-panelHeight)
          :Math.min(maxBottom-panelHeight,rect.bottom+gap);

        const nextPosition:PopoverPosition={top,left,width,maxHeight,origin:openAbove?"bottom left":"top left"};
        setPosition(current=>current&&Math.abs(current.top-nextPosition.top)<0.5&&Math.abs(current.left-nextPosition.left)<0.5&&Math.abs(current.width-nextPosition.width)<0.5&&Math.abs(current.maxHeight-nextPosition.maxHeight)<0.5&&current.origin===nextPosition.origin?current:nextPosition);
      });
    };

    const onPointerDown=(event:PointerEvent)=>{
      const target=event.target;
      if(!(target instanceof Node))return;
      if(anchorRef.current?.contains(target)||panelRef.current?.contains(target))return;
      onClose();
    };
    const onKeyDown=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){
        event.preventDefault();
        event.stopPropagation();
        onClose();
        requestAnimationFrame(()=>anchorRef.current?.querySelector<HTMLButtonElement>("button")?.focus({preventScroll:true}));
      }
    };

    update();
    const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(update):null;
    if(anchorRef.current)observer?.observe(anchorRef.current);
    if(panelRef.current)observer?.observe(panelRef.current);
    window.addEventListener("resize",update);
    window.addEventListener("scroll",update,true);
    window.visualViewport?.addEventListener("resize",update);
    window.visualViewport?.addEventListener("scroll",update);
    document.addEventListener("pointerdown",onPointerDown);
    document.addEventListener("keydown",onKeyDown);

    return()=>{
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize",update);
      window.removeEventListener("scroll",update,true);
      window.visualViewport?.removeEventListener("resize",update);
      window.visualViewport?.removeEventListener("scroll",update);
      document.removeEventListener("pointerdown",onPointerDown);
      document.removeEventListener("keydown",onKeyDown);
    };
  },[anchorRef,open,onClose]);

  if(!open||typeof document==="undefined")return null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label={label}
      tabIndex={-1}
      id="tutor-composer-popover"
      data-responsive-popover
      className="tutor-composer-popover fixed z-[100] overflow-y-auto overscroll-contain rounded-2xl border p-2 shadow-2xl outline-none"
      style={{
        top:position?.top??0,
        left:position?.left??0,
        width:position?.width??248,
        maxHeight:position?.maxHeight??0,
        visibility:position?"visible":"hidden",
        transformOrigin:position?.origin??"bottom left",
        background:"var(--ui-panel-raised)",
        borderColor:"var(--ui-border-strong)",
        color:"var(--ui-text)",
        boxShadow:"var(--ui-shadow)"
      }}
    >
      {children}
    </div>,
    document.body
  );
}
