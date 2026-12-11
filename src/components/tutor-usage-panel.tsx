"use client";

import {useCallback,useEffect,useState} from "react";
import {AlertCircle,RefreshCw} from "lucide-react";

type PeriodTotals={
 inputTokens:number;outputTokens:number;otherTokens:number;totalTokens:number;cachedInputTokens:number;
 inputTokenReports:number;outputTokenReports:number;otherTokenReports:number;totalTokenReports:number;cachedInputTokenReports:number;
 reportedRequests:number;partialRequests:number;unreportedRequests:number;requests:number;
 imageRequests:number;imageNeuronUnits:number;imageNeuronReports:number;transcriptionRequests:number;transcriptionSeconds:number;transcriptionDurationReports:number;
};
type ModelRouteItem={
 source:"chat"|"code"|"live"|"image"|"transcription";
 provider:"Groq"|"Gemini"|"Cloudflare Workers AI";
 latestModel:string;
 latestAt:string;
 models:string[];
 attempts:number;
};
type UsageResponse={
 scope:"browser";
 checkedAt:string;
 limits:{dailyTokens:number|null;weeklyTokens:number|null};
 daily:PeriodTotals;
 weekly:PeriodTotals;
 modelRouting:ModelRouteItem[];
};
const numberFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:0});
const unitFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
function tokenCount(value:number){return numberFormat.format(value)+" tokens";}
function reportedMetric(value:number,reports:number){return reports>0?tokenCount(value)+" · "+numberFormat.format(reports)+" report(s)":"Not returned by provider";}
function percentage(value:number,limit:number){return Math.min(100,Math.max(0,value/limit*100));}
function level(percent:number){return percent>=90?"red":percent>=80?"yellow":"green";}
function safeShare(value:number,total:number){return total>0?Math.min(100,Math.max(0,value/total*100)):0;}
function minutes(value:number){return unitFormat.format(value/60)+" min";}

function UsageDetails({label,value}:{label:string;value:PeriodTotals}){
 return <div className="tutor-usage-details">
  <p className="tutor-usage-tooltip-title">{label} breakdown</p>
  <div className="tutor-usage-tooltip-grid">
   <span>Input tokens</span><strong>{reportedMetric(value.inputTokens,value.inputTokenReports)}</strong>
   <span>Output tokens</span><strong>{reportedMetric(value.outputTokens,value.outputTokenReports)}</strong>
   <span>Reasoning / thinking tokens</span><strong>{reportedMetric(value.otherTokens,value.otherTokenReports)}</strong>
   <span>Cached input tokens</span><strong>{reportedMetric(value.cachedInputTokens,value.cachedInputTokenReports)}</strong>
   <span>Total provider tokens</span><strong>{reportedMetric(value.totalTokens,value.totalTokenReports)}</strong>
  </div>
  <p className="tutor-usage-tooltip-section">Provider reports</p>
  <div className="tutor-usage-tooltip-grid">
   <span>Complete</span><strong>{numberFormat.format(value.reportedRequests)}</strong>
   <span>Partial</span><strong>{numberFormat.format(value.partialRequests)}</strong>
   <span>Without token counters</span><strong>{numberFormat.format(value.unreportedRequests)}</strong>
   <span>Total model attempts</span><strong>{numberFormat.format(value.requests)}</strong>
  </div>
  <p className="tutor-usage-tooltip-section">Non-token services</p>
  <div className="tutor-usage-tooltip-grid">
   <span>Image model attempts</span><strong>{numberFormat.format(value.imageRequests)}</strong>
   <span>Cloudflare Workers AI neurons</span><strong>{value.imageNeuronReports>0?unitFormat.format(value.imageNeuronUnits)+" ("+value.imageNeuronReports+"/"+value.imageRequests+" reported)":value.imageRequests>0?"Not returned by image response":"No image requests"}</strong>
   <span>Audio transcription attempts</span><strong>{numberFormat.format(value.transcriptionRequests)}</strong>
   <span>Transcribed audio duration</span><strong>{value.transcriptionDurationReports>0?minutes(value.transcriptionSeconds)+" ("+value.transcriptionDurationReports+"/"+value.transcriptionRequests+" reported)":value.transcriptionRequests>0?"Not returned by transcription response":"No transcription requests"}</strong>
  </div>
  <p className="tutor-usage-tooltip-note">Only provider-returned usage values are shown. Missing token counts are never estimated. Image model attempts are counted separately from token requests; older entries may include only successful generations. Images use Cloudflare neurons, and transcription is duration-based rather than token-based.</p>
 </div>;
}

function UsageRow({label,value,limit}:{label:string;value:PeriodTotals;limit:number|null}){
 const [detailsOpen,setDetailsOpen]=useState(false);
 const completeCoverage=value.requests>0&&value.partialRequests===0&&value.unreportedRequests===0&&value.totalTokenReports===value.requests;
 const percent=limit&&limit>0&&value.totalTokenReports>0?percentage(value.totalTokens,limit):null;
 const incompleteSummary=numberFormat.format(value.partialRequests)+" partial · "+numberFormat.format(value.unreportedRequests)+" without counters";
 const totalLabel=value.requests===0?"No provider requests":completeCoverage?tokenCount(value.totalTokens):value.totalTokenReports>0?tokenCount(value.totalTokens)+" known · "+numberFormat.format(value.totalTokenReports)+"/"+numberFormat.format(value.requests)+" attempts":"Provider totals not reported";
 const rowStatus=value.requests===0?"No provider requests":percent!==null?Math.round(percent)+"% of "+tokenCount(limit!) +(completeCoverage?"":" · Incomplete: "+incompleteSummary):completeCoverage?"Server limit not configured":"Incomplete usage: "+incompleteSummary+(limit&&limit>0?"":" · Server limit not configured");
 const inputShare=safeShare(value.inputTokens,value.totalTokens);
 const outputShare=safeShare(value.outputTokens,value.totalTokens);
 const otherShare=safeShare(value.otherTokens,value.totalTokens);
 return <div className="tutor-usage-row">
  <div className="tutor-usage-row-heading">
   <span>{label}</span>
   <strong>{totalLabel}</strong>
  </div>
  <div className="tutor-usage-track" role="progressbar" aria-label={label+" token usage"} aria-valuemin={0} aria-valuemax={limit??undefined} aria-valuenow={limit&&limit>0?Math.min(value.totalTokens,limit):value.totalTokens} aria-valuetext={percent===null?rowStatus:percent+" percent of server limit"}>
   <span className="tutor-usage-fill" data-level={percent===null?"unset":level(percent)} style={{width:(percent??0)+"%"}}>
    <span className="tutor-usage-fill-input" style={{width:inputShare+"%"}}/>
    <span className="tutor-usage-fill-output" style={{width:outputShare+"%"}}/>
    <span className="tutor-usage-fill-other" style={{width:otherShare+"%"}}/>
   </span>
  </div>
  <div className="tutor-usage-row-foot">
   <span>{rowStatus}</span>
   <span className="tutor-usage-info-wrap">
    <button type="button" className="tutor-usage-info" aria-label={(detailsOpen?"Hide ":"Show ")+label+" usage breakdown"} title={(detailsOpen?"Hide ":"Show ")+label+" details"} aria-expanded={detailsOpen} onClick={()=>setDetailsOpen(value=>!value)}><AlertCircle size={13}/><span>{detailsOpen?"Hide details":"Details"}</span></button>
   </span>
  </div>
  {detailsOpen&&<UsageDetails label={label} value={value}/>}
 </div>;
}

const MODEL_SOURCE_LABEL:Record<ModelRouteItem["source"],string>={
 chat:"Tutor chat",code:"Tutor X coding",live:"Live conversation",image:"Image generation",transcription:"Voice transcription"
};
function ModelRouting({items}:{items:ModelRouteItem[]}){
 return <div className="tutor-usage-model-routing">
  <div className="tutor-usage-model-heading"><span>Models actually used</span><span>Last 7 days</span></div>
  {!items.length?<p className="tutor-usage-model-empty">No provider model attempts have been recorded in this period.</p>:items.map(item=>{
   const alternatives=item.models.filter(model=>model!==item.latestModel);
   return <div key={item.source+"-"+item.provider} className="tutor-usage-model-row">
    <div className="tutor-usage-model-top"><strong>{MODEL_SOURCE_LABEL[item.source]}</strong><span>{item.provider}</span></div>
    <div className="tutor-usage-model-latest"><span>Most recently used</span><strong>{item.latestModel}</strong></div>
    <div className="tutor-usage-model-meta">{numberFormat.format(item.attempts)} actual attempt(s){alternatives.length?" · Other models tried: "+alternatives.join(", "):""}</div>
   </div>;
  })}
  <p className="tutor-usage-model-note">This is recent provider usage, not a promise about the next model. A fallback appears here only after that model has actually been called.</p>
 </div>;
}

export default function TutorUsagePanel(){
 const [data,setData]=useState<UsageResponse|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const load=useCallback(async(signal?:AbortSignal)=>{
  setLoading(true);setError("");
  try{
   const offsetMinutes=new Date().getTimezoneOffset();
   const response=await fetch("/api/usage?offsetMinutes="+encodeURIComponent(String(offsetMinutes)),{cache:"no-store",signal});
   const result=await response.json() as UsageResponse&{error?:string};
   if(!response.ok)throw new Error(result.error??"Server token usage is unavailable.");
   if(result.scope!=="browser"||!result.daily||!result.weekly||!result.limits)throw new Error("The server returned an incomplete usage report.");
   setData(result);
  }catch(cause){if(!signal?.aborted)setError(cause instanceof Error?cause.message:"Server token usage is unavailable.");}
  finally{if(!signal?.aborted)setLoading(false);}
 },[]);
 useEffect(()=>{
  const controller=new AbortController();
  queueMicrotask(()=>{if(!controller.signal.aborted)void load(controller.signal);});
  return()=>controller.abort();
 },[load]);
 return <section className="tutor-usage-panel" aria-label="Token usage">
  <div className="tutor-usage-header">
   <div><p className="tutor-settings-label">Usage</p><p className="tutor-usage-caption">Provider-reported usage across Tutor and Tutor X on this browser profile.</p></div>
   <button type="button" onClick={()=>void load()} disabled={loading} className="tutor-usage-refresh" aria-label="Refresh usage" title="Refresh usage">{loading?<RefreshCw size={14} className="animate-spin"/>:<RefreshCw size={14}/>}</button>
  </div>
  {loading&&!data?<p className="tutor-usage-state">Loading server usage…</p>:error&&!data?<div className="tutor-usage-error">{error}</div>:data&&<>
   <ModelRouting items={data.modelRouting??[]}/>
   <UsageRow label="Daily usage" value={data.daily} limit={data.limits.dailyTokens}/>
   <UsageRow label="Weekly usage" value={data.weekly} limit={data.limits.weeklyTokens}/>
   <p className="tutor-usage-footnote">Daily totals reset at local midnight; weekly totals start on Monday. Image model attempts and Cloudflare neurons are reported separately from token usage; audio transcription is tracked by provider-reported duration. Percentages and colors use known provider-reported totals only; missing request counters are excluded rather than estimated. Green is below 80%, yellow is 80–89%, and red starts at 90%. Percentages require a configured server token limit.</p>
   {error&&<p className="tutor-usage-error mt-2">{error}</p>}
  </>}
 </section>;
}
