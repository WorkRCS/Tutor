import {NextResponse} from "next/server";
import {getTutorBrowserScope} from "@/lib/server/user-scope";
import {getTutorUsageModelSummary,getTutorUsageTotals,recordTutorUsageEvent} from "@/lib/db/mongodb";
export const runtime="nodejs";

function positiveLimit(value:string|undefined):number|null{
 if(!value?.trim())return null;
 const parsed=Number(value);
 return Number.isSafeInteger(parsed)&&parsed>0?parsed:null;
}
function safeCount(value:unknown):number|null{
 return typeof value==="number"&&Number.isSafeInteger(value)&&value>=0&&value<=2_000_000_000?value:null;
}
function periodStarts(now:Date,offsetMinutes:number){
 // Date.getTimezoneOffset convention: UTC minus local time.
 const localNow=new Date(now.getTime()-offsetMinutes*60_000);
 const y=localNow.getUTCFullYear(),m=localNow.getUTCMonth(),d=localNow.getUTCDate();
 const dayStart=new Date(Date.UTC(y,m,d)+offsetMinutes*60_000);
 const daysSinceMonday=(localNow.getUTCDay()+6)%7;
 const weekStart=new Date(Date.UTC(y,m,d-daysSinceMonday)+offsetMinutes*60_000);
 return {dayStart,weekStart};
}

export async function GET(request:Request){
 try{
  const ownerId=await getTutorBrowserScope();
  const params=new URL(request.url).searchParams;
  const parsedOffset=Number(params.get("offsetMinutes")??0);
  const offsetMinutes=Number.isFinite(parsedOffset)?Math.max(-840,Math.min(840,Math.trunc(parsedOffset))):0;
  const now=new Date(),periods=periodStarts(now,offsetMinutes);
  const [totals,modelRouting]=await Promise.all([getTutorUsageTotals(ownerId,periods.dayStart,periods.weekStart),getTutorUsageModelSummary(ownerId,periods.weekStart)]);
  return NextResponse.json({
   scope:"browser",
   timezoneOffsetMinutes:offsetMinutes,
   checkedAt:now.toISOString(),
   periods:{dayStart:periods.dayStart.toISOString(),weekStart:periods.weekStart.toISOString()},
   limits:{
    dailyTokens:positiveLimit(process.env.TUTOR_DAILY_TOKEN_LIMIT),
    weeklyTokens:positiveLimit(process.env.TUTOR_WEEKLY_TOKEN_LIMIT)
   },
   modelRouting:modelRouting.map(item=>({...item,latestAt:item.latestAt.toISOString()})),
   ...totals
  },{headers:{"Cache-Control":"no-store"}});
 }catch(error){
  console.error("[Tutor][usage] Unable to read server token usage.",error);
  return NextResponse.json({error:"Server token usage is temporarily unavailable."},{status:503,headers:{"Cache-Control":"no-store"}});
 }
}

/** Gemini Live sends provider UsageMetadata over its authenticated live session.
 * The browser relays those exact provider counters; the server assigns the
 * browser scope and stores a deduplicated usage event. */
export async function POST(request:Request){
 try{
  const body=await request.json() as Record<string,unknown>;
  if(body.source!=="live"||body.provider!=="Gemini")return NextResponse.json({error:"Unsupported usage source."},{status:400});
  const id=String(body.id??"");
  const model=String(body.model??"").trim().slice(0,120);
  if(!/^[a-f0-9-]{36}$/i.test(id)||!model)return NextResponse.json({error:"Invalid usage event."},{status:400});
  const inputTokens=safeCount(body.inputTokens),outputTokens=safeCount(body.outputTokens);
  const otherTokens=safeCount(body.otherTokens),totalTokens=safeCount(body.totalTokens);
  const cachedInputTokens=safeCount(body.cachedInputTokens);
  if(inputTokens===null&&outputTokens===null&&otherTokens===null&&totalTokens===null&&cachedInputTokens===null)return NextResponse.json({error:"No provider usage counts were supplied."},{status:400});
  const exactTotal=totalTokens??(inputTokens!==null&&outputTokens!==null?inputTokens+outputTokens+(otherTokens??0):null);
  const status=inputTokens!==null&&outputTokens!==null&&exactTotal!==null?"reported":"partial";
  const ownerId=await getTutorBrowserScope();
  await recordTutorUsageEvent({
   id,ownerId,source:"live",provider:"Gemini",model,status,
   inputTokens,outputTokens,otherTokens,totalTokens:exactTotal,cachedInputTokens,
   billableUnits:null,billableUnit:null,durationSeconds:null
  });
  return NextResponse.json({saved:true},{headers:{"Cache-Control":"no-store"}});
 }catch(error){
  console.error("[Tutor][usage] Unable to record Gemini Live usage.",error);
  return NextResponse.json({error:"Server token usage could not be recorded."},{status:503,headers:{"Cache-Control":"no-store"}});
 }
}
