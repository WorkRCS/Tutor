import "server-only";

export type TokenUsageStatus="reported"|"partial"|"unreported";
export type TutorUsageSource="chat"|"code"|"live";
export type ModelTokenUsage={
 status:TokenUsageStatus;
 inputTokens:number|null;
 outputTokens:number|null;
 otherTokens:number|null;
 totalTokens:number|null;
 cachedInputTokens:number|null;
};

type UnknownRecord=Record<string,unknown>;
function record(value:unknown):UnknownRecord{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as UnknownRecord:{};
}
function count(value:unknown):number|null{
 return typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:null;
}
function firstCount(sources:UnknownRecord[],keys:string[]):number|null{
 for(const source of sources)for(const key of keys){
  const value=count(source[key]);
  if(value!==null)return value;
 }
 return null;
}

/** Use provider-reported counters only. Keep partial counters instead of dropping known token totals. */
export function readModelTokenUsage(message:{
 usage_metadata?:unknown;
 response_metadata?:unknown;
}):ModelTokenUsage{
 const response=record(message.response_metadata);
 const usage=record(message.usage_metadata);
 const providerUsage=record(response.tokenUsage??response.usageMetadata??response.usage_metadata??response.usage);
 const sources=[usage,providerUsage,response];
 let inputTokens=firstCount(sources,["input_tokens","inputTokens","prompt_tokens","promptTokens","promptTokenCount"]);
 const toolPromptTokens=firstCount(sources,["toolUsePromptTokenCount","tool_use_prompt_tokens"]);
 if(inputTokens!==null&&toolPromptTokens!==null)inputTokens+=toolPromptTokens;
 const outputTokens=firstCount(sources,["output_tokens","outputTokens","completion_tokens","completionTokens","candidatesTokenCount","responseTokenCount"]);
 const providerOtherTokens=firstCount(sources,["thoughtsTokenCount","thought_tokens","reasoning_tokens"]);
 const providerTotal=firstCount(sources,["total_tokens","totalTokens","totalTokenCount"]);
 const inputDetails=record(usage.input_token_details??usage.inputTokenDetails);
 const promptDetails=record(providerUsage.prompt_tokens_details??providerUsage.promptTokensDetails??response.prompt_tokens_details);
 const cachedInputTokens=firstCount([usage,providerUsage,inputDetails,promptDetails,response],["cached_tokens","cachedTokens","cache_read","cache_read_input_tokens","cachedContentTokenCount"]);
 const knownSubtotal=[inputTokens,outputTokens,providerOtherTokens].reduce<number>((sum,value)=>sum+(value??0),0);
 const hasKnownCount=inputTokens!==null||outputTokens!==null||providerOtherTokens!==null;
 const totalTokens=providerTotal??(inputTokens!==null&&outputTokens!==null?inputTokens+outputTokens+(providerOtherTokens??0):null);
 const otherTokens=providerOtherTokens??(totalTokens!==null&&inputTokens!==null&&outputTokens!==null?Math.max(0,totalTokens-inputTokens-outputTokens):null);
 const any= inputTokens!==null||outputTokens!==null||otherTokens!==null||totalTokens!==null;
 const complete=inputTokens!==null&&outputTokens!==null&&totalTokens!==null;
 return {status:complete?"reported":any?"partial":"unreported",inputTokens,outputTokens,otherTokens,totalTokens,cachedInputTokens};
}
