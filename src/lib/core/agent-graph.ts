import "server-only";
import {AIMessage,type AIMessageChunk} from "@langchain/core/messages";
import {END,MessagesAnnotation,START,StateGraph} from "@langchain/langgraph";
import {ToolNode,toolsCondition} from "@langchain/langgraph/prebuilt";
import type {BaseChatModel} from "@langchain/core/language_models/chat_models";
import type {StructuredTool} from "@langchain/core/tools";
import type {RunnableConfig} from "@langchain/core/runnables";

function textDelta(content:unknown):string{
  if(typeof content==="string")return content;
  if(!Array.isArray(content))return "";
  return content.map(part=>{
    if(typeof part==="string")return part;
    if(part&&typeof part==="object"&&"text" in part)return String((part as {text:unknown}).text);
    return "";
  }).join("");
}

function retryableModelError(error:unknown){
  const status=Number((error as {status?:number;statusCode?:number}|null)?.status
    ??(error as {statusCode?:number}|null)?.statusCode??0);
  const message=error instanceof Error?error.message.toLowerCase():"";
  if(status===401)return false;
  return [400,403,404,408,409,429,500,502,503,504].includes(status)
    ||/model.*(not found|unavailable|unsupported|does not exist)|overloaded|rate.?limit|resource exhausted|temporarily unavailable/.test(message);
}

/**
 * Route each model step through the first active provider model. If a model
 * rejects a request before returning visible content, retry on the next active
 * model without duplicating partial tokens in the user's transcript.
 */
export function createTutorAgent(
  models:BaseChatModel|BaseChatModel[],
  tools:StructuredTool[],
  emitToken:(token:string)=>void,
  emitStatus?:(label:string)=>void
){
  const candidates=Array.isArray(models)?models:[models];
  const callBrain=async(state:typeof MessagesAnnotation.State,config:RunnableConfig)=>{
    let lastError:unknown;
    for(let index=0;index<candidates.length;index++){
      const model=candidates[index];
      let aggregate:AIMessageChunk|undefined;
      let emittedVisibleText=false;
      try{
        if(typeof model.bindTools!=="function")throw new Error("The configured AI model does not support tool calling.");
        const runnable=model.bindTools(tools);
        for await(const chunk of await runnable.stream(state.messages,{signal:config.signal})){
          aggregate=aggregate?aggregate.concat(chunk):chunk;
          const delta=textDelta(chunk.content);
          if(delta){emittedVisibleText=true;emitToken(delta);}
        }
        if(!aggregate)throw new Error("The assistant did not return a message.");
        return {messages:[new AIMessage({
          content:aggregate.content,
          tool_calls:aggregate.tool_calls??[],
          invalid_tool_calls:aggregate.invalid_tool_calls??[],
          additional_kwargs:aggregate.additional_kwargs??{},
          response_metadata:aggregate.response_metadata??{}
        })]};
      }catch(error){
        lastError=error;
        if(config.signal?.aborted||emittedVisibleText||index===candidates.length-1||!retryableModelError(error))throw error;
        emitStatus?.("Switching to another available AI model");
      }
    }
    throw lastError??new Error("No available AI model could complete the request.");
  };

  return new StateGraph(MessagesAnnotation)
    .addNode("agent",callBrain)
    .addNode("tools",new ToolNode(tools))
    .addEdge(START,"agent")
    .addConditionalEdges("agent",toolsCondition,["tools",END])
    .addEdge("tools","agent")
    .compile();
}
