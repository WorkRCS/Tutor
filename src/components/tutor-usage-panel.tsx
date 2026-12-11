"use client";

import {useCallback,useEffect,useState} from "react";
import {AlertCircle,RefreshCw} from "lucide-react";

type PeriodTotals={
 inputTokens:number;outputTokens:number;otherTokens:number;totalTokens:number;
 reportedRequests:number;partialRequests:number;unreportedRequests:number;requests:number;
};
type UsageResponse={
 scope:"browser";
 checkedAt:string;
 limits:{dailyTokens:number|null;weeklyTokens:number|null};
 daily:PeriodTotals;
 weekly:PeriodTotals;
};
const numberFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:0});
function tokenCount(value:number){return numberFormat.format(value)+" tokens";}
function percentage(value:number,limit:number){return Math.min(100,Math.max(0,Math.round(value/limit*100)));}
function level(percent:number){return percent>=90?"red":percent>60?"yellow":"green";}
function detailText(label:string,value:PeriodTotals){
 return label+" usage details\nKnown input counters: "+tokenCount(value.inputTokens)
  +"\nKnown output counters: "+tokenCount(value.outputTokens)
  +"\nKnown other provider counters (for example reasoning/tool tokens): "+tokenCount(value.otherTokens)
  +"\nKnown total counters: "+tokenCount(value.totalTokens)
  +"\nComplete usage reports: "+value.reportedRequests
  +"\nPartial usage reports: "+value.partialRequests
  +"\nRequests with no token counters: "+value.unreportedRequests
  +"\nTotal model attempts: "+value.requests
  +"\nOnly provider-returned numeric counters are summed; missing values are not estimated.";
}

function UsageRow({label,value,limit}:{label:string;value:PeriodTotals;limit:number|null}){
 const percent=limit&&limit>0?percentage(value.totalTokens,limit):null;
 const fill=percent===null?0:percent;
 return <div className="tutor-usage-row">
  <div className="tutor-usage-row-heading">
   <span>{label}</span>
   <strong>{tokenCount(value.totalTokens)}</strong>
  </div>
  <div className="tutor-usage-track" role="progressbar" aria-label={label+" token usage"} aria-valuemin={0} aria-valuemax={limit??undefined} aria-valuenow={value.totalTokens} aria-valuetext={percent===null?tokenCount(value.totalTokens)+", server limit not configured":percent+" percent of server limit"}>
   <span className="tutor-usage-fill" data-level={percent===null?"unset":level(percent)} style={{width:fill+"%"}}/>
  </div>
  <div className="tutor-usage-row-foot">
   <span>{percent===null?"Server limit not configured":percent+"% of "+tokenCount(limit!)}</span>
   <span className="tutor-usage-info" tabIndex={0} role="img" aria-label={detailText(label,value)} title={detailText(label,value)}>
    <AlertCircle size={14}/>
   </span>
  </div>
 </div>;
}

export default function TutorUsagePanel(){
 const [data,setData]=useState<UsageResponse|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const offsetMinutes=new Date().getTimezoneOffset();
   const response=await fetch("/api/usage?offsetMinutes="+encodeURIComponent(String(offsetMinutes)),{cache:"no-store"});
   const result=await response.json() as UsageResponse&{error?:string};
   if(!response.ok)throw new Error(result.error??"Server token usage is unavailable.");
   if(result.scope!=="browser"||!result.daily||!result.weekly||!result.limits)throw new Error("The server returned an incomplete usage report.");
   setData(result);
  }catch(cause){setError(cause instanceof Error?cause.message:"Server token usage is unavailable.");}
  finally{setLoading(false);}
 },[]);
 useEffect(()=>{
  let active=true;
  queueMicrotask(()=>{if(active)void load();});
  return()=>{active=false;};
 },[load]);
 return <section className="tutor-usage-panel" aria-label="Token usage">
  <div className="tutor-usage-header">
   <div><p className="tutor-settings-label">Token usage</p><p className="tutor-usage-caption">Actual provider-reported usage for this browser profile.</p></div>
   <button type="button" onClick={()=>void load()} disabled={loading} className="tutor-usage-refresh" aria-label="Refresh token usage" title="Refresh usage">{loading?<RefreshCw size={14} className="animate-spin"/>:<RefreshCw size={14}/>}</button>
  </div>
  {loading&&!data?<p className="tutor-usage-state">Loading server usage…</p>:error&&!data?<div className="tutor-usage-error">{error}</div>:data&&<>
   <UsageRow label="Daily usage" value={data.daily} limit={data.limits.dailyTokens}/>
   <UsageRow label="Weekly usage" value={data.weekly} limit={data.limits.weeklyTokens}/>
   {(data.weekly.partialRequests>0||data.weekly.unreportedRequests>0)&&<p className="tutor-usage-warning"><AlertCircle size={13}/> {data.weekly.partialRequests} request(s) returned partial counters and {data.weekly.unreportedRequests} returned no counters. Every numeric counter the provider supplied is included; missing values are not estimated. Open the information icon for the breakdown.</p>}
   <p className="tutor-usage-footnote">Daily totals reset at local midnight; weekly totals start on Monday. Input, output and total are based on provider usage reports. Daily and weekly percentage bars require server limits to be configured.</p>
   {error&&<p className="tutor-usage-error mt-2">{error}</p>}
  </>}
 </section>;
}
