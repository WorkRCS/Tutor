"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {BarChart3,CheckCircle2,ChevronRight,Moon,Palette,PlugZap,RefreshCw,Settings2,Sun,X,AlertCircle} from "lucide-react";
import TutorUsagePanel from "@/components/tutor-usage-panel";

type ThemePreference="light"|"dark";
type Props={theme:ThemePreference;onChangeTheme:(theme:ThemePreference)=>void;onClose:()=>void};
type ServiceItem={id:string;label:string;status:"connected"|"missing"|"error"|"optional";message:string};
type Section="usage"|"appearance"|"services";

const navigation:{id:Section;label:string;description:string;icon:typeof BarChart3}[]=[
 {id:"usage",label:"Usage",description:"Tokens and model activity",icon:BarChart3},
 {id:"appearance",label:"Appearance",description:"Theme and display",icon:Palette},
 {id:"services",label:"Connections",description:"Backend service status",icon:PlugZap}
];

export default function TutorSettingsDialog({theme,onChangeTheme,onClose}:Props){
 const [section,setSection]=useState<Section>("usage");
 const dialogRef=useRef<HTMLElement|null>(null);
 const closeRef=useRef(onClose);
 useEffect(()=>{closeRef.current=onClose;},[onClose]);
 useEffect(()=>{
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
  const previousOverflow=document.body.style.overflow;
  document.body.style.overflow="hidden";
  const frame=requestAnimationFrame(()=>dialogRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({preventScroll:true}));
  const onKeyDown=(event:KeyboardEvent)=>{
   if(event.key==="Escape"){event.preventDefault();closeRef.current();return;}
   if(event.key!=="Tab")return;
   const dialog=dialogRef.current;
   if(!dialog)return;
   const items=Array.from(dialog.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(item=>item.offsetParent!==null);
   if(!items.length){event.preventDefault();dialog.focus();return;}
   const first=items[0],last=items[items.length-1];
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
  document.addEventListener("keydown",onKeyDown);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener("keydown",onKeyDown);document.body.style.overflow=previousOverflow;if(previous?.isConnected)previous.focus({preventScroll:true});};
 },[]);
 const [services,setServices]=useState<ServiceItem[]>([]);
 const [checking,setChecking]=useState(false);
 const [serviceError,setServiceError]=useState("");
 const checkServices=useCallback(async()=>{
  setChecking(true);setServiceError("");
  try{
   const response=await fetch("/api/health",{cache:"no-store"});
   const data=await response.json();
   if(!response.ok)throw new Error(String(data.error??"Service status is unavailable."));
   setServices(Array.isArray(data.services)?data.services:[]);
  }catch(error){setServiceError(error instanceof Error?error.message:"Cannot reach the Tutor service.");}
  finally{setChecking(false);}
 },[]);
 return <div className="tutor-dialog-backdrop tutor-modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-5" onClick={onClose}>
  <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tutor-settings-title" className="tutor-dialog tutor-settings-dialog tutor-settings-shell" onClick={event=>event.stopPropagation()}>
   <header className="tutor-settings-topbar">
    <div className="min-w-0"><p className="tutor-settings-eyebrow">WORKSPACE PREFERENCES</p><h2 id="tutor-settings-title">Settings</h2><p>Manage your usage, appearance and connections.</p></div>
    <button type="button" onClick={onClose} className="tutor-settings-close" aria-label="Close settings"><X size={18}/></button>
   </header>
   <div className="tutor-settings-body">
    <nav className="tutor-settings-nav" aria-label="Settings sections">
     <span className="tutor-settings-nav-label">PREFERENCES</span>
     {navigation.map(item=>{
      const Icon=item.icon,active=section===item.id;
      return <button key={item.id} type="button" onClick={()=>setSection(item.id)} aria-current={active?"page":undefined} className={"tutor-settings-nav-item "+(active?"is-active":"")}>
       <span className="tutor-settings-nav-icon"><Icon size={17}/></span>
       <span className="min-w-0 flex-1"><strong>{item.label}</strong><small>{item.description}</small></span>
       <ChevronRight size={14} className="tutor-settings-nav-arrow"/>
      </button>;
     })}
     <div className="tutor-settings-nav-foot"><Settings2 size={14}/><span>Saved in this browser</span></div>
    </nav>
    <div className="tutor-settings-content" key={section}>
     {section==="usage"&&<div className="tutor-settings-page"><div className="tutor-settings-page-heading"><span className="tutor-settings-page-icon"><BarChart3 size={18}/></span><div><h3>Usage</h3><p>Provider-reported activity across Tutor and Tutor X.</p></div></div><TutorUsagePanel/></div>}
     {section==="appearance"&&<div className="tutor-settings-page"><div className="tutor-settings-page-heading"><span className="tutor-settings-page-icon"><Palette size={18}/></span><div><h3>Appearance</h3><p>Choose how Tutor looks on this device.</p></div></div>
      <div className="tutor-settings-option-group"><div><strong>Colour theme</strong><p>Your preference is applied across chat and Tutor X.</p></div>
       <div className="tutor-settings-theme-grid">
        {(["light","dark"] as const).map(option=><button key={option} type="button" onClick={()=>onChangeTheme(option)} aria-pressed={theme===option} className="tutor-settings-theme-card" data-selected={theme===option}>
         <span className={"tutor-settings-theme-preview is-"+option}>{option==="light"?<Sun size={23}/>:<Moon size={23}/>}</span>
         <span><strong>{option==="light"?"Light":"Dark"}</strong><small>{option==="light"?"Bright surfaces":"Low-light surfaces"}</small></span>
         {theme===option&&<CheckCircle2 size={16} className="tutor-settings-theme-check"/>}
        </button>)}
       </div>
      </div>
      <p className="tutor-settings-helper">Choose the light or dark workspace. Your selection is saved automatically.</p>
     </div>}
     {section==="services"&&<div className="tutor-settings-page"><div className="tutor-settings-page-heading"><span className="tutor-settings-page-icon"><PlugZap size={18}/></span><div><h3>Service connections</h3><p>Check the services Tutor can currently reach.</p></div></div>
      <div className="tutor-settings-service-toolbar"><div><strong>Connection health</strong><p>Only status is shown. Secret keys are never displayed.</p></div><button type="button" onClick={()=>void checkServices()} disabled={checking} className="tutor-settings-refresh">{checking?<RefreshCw size={14} className="animate-spin"/>:<RefreshCw size={14}/>}Refresh</button></div>
      {serviceError&&<div className="tutor-settings-service-error"><AlertCircle size={15}/>{serviceError}</div>}
      {!services.length&&!serviceError&&<div className="tutor-settings-empty"><PlugZap size={22}/><strong>Service status not checked</strong><p>Refresh to inspect the current backend connections.</p></div>}
      <div className="tutor-settings-service-list">{services.map(item=><article key={item.id} className="tutor-settings-service-row"><span className={"tutor-settings-service-dot is-"+item.status}/><div className="min-w-0 flex-1"><strong>{item.label}</strong><p>{item.message}</p></div><span className={"tutor-settings-service-status is-"+item.status}>{item.status}</span></article>)}</div>
     </div>}
    </div>
   </div>
   <footer className="tutor-settings-footer"><span>Changes are saved automatically.</span><button type="button" onClick={onClose}>Done</button></footer>
  </section>
 </div>;
}
