import "server-only";
import {recordTutorUsageEvent} from "@/lib/db/mongodb";
import type {ModelTokenUsage} from "@/lib/core/token-usage";

export type UsageSource="chat"|"edu"|"code"|"live";
export type UsageProvider="Groq"|"Gemini";

export async function recordModelUsageEvent(input:{
 ownerId:string;
 source:UsageSource;
 provider:UsageProvider;
 model:string;
 usage:ModelTokenUsage;
}){
 const {ownerId,source,provider,model,usage}=input;
 await recordTutorUsageEvent({
  ownerId,source,provider,model,status:usage.status,
  inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,
  otherTokens:usage.otherTokens,totalTokens:usage.totalTokens,
  cachedInputTokens:usage.cachedInputTokens,
  billableUnits:null,billableUnit:null,durationSeconds:null
 });
}
