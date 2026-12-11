import "server-only";

export type TokenUsageStatus="reported"|"unreported";
export type TutorUsageSource="chat"|"code"|"live";
export type ModelTokenUsage={
 status:TokenUsageStatus;
 inputTokens:number|null;
 outputTokens:number|null;
 otherTokens:number|null;
 totalTokens:number|null;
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

/** Read only counts returned by the model provider; never estimate tokens from text. */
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
 const totalTokens=firstCount(sources,["total_tokens","totalTokens","totalTokenCount"]);
 if(inputTokens!==null&&outputTokens!==null){
  const total=totalTokens??(inputTokens+outputTokens);
  return {status:"reported",inputTokens,outputTokens,otherTokens:Math.max(0,total-inputTokens-outputTokens),totalTokens:total};
 }
 return {status:"unreported",inputTokens,outputTokens,otherTokens:null,totalTokens};
}
