import "server-only";
import {AIMessage,HumanMessage,SystemMessage,ToolMessage,type BaseMessage,type AIMessageChunk} from "@langchain/core/messages";
import {END,MessagesAnnotation,START,StateGraph} from "@langchain/langgraph";
import {ToolNode} from "@langchain/langgraph/prebuilt";
import type {StructuredTool} from "@langchain/core/tools";
import type {RunnableConfig} from "@langchain/core/runnables";
import type {TutorModelCandidate} from "@/lib/core/ai-engine";
import {readModelTokenUsage,type ModelTokenUsage} from "@/lib/core/token-usage";
import {TUTOR_IDENTITY_POLICY} from "@/lib/core/identity";


function modelSafeContent(content:unknown):string{
  if(typeof content==="string")return content;
  if(content===null||content===undefined)return "";
  if(Array.isArray(content)){
    return content.map(part=>{
      if(typeof part==="string")return part;
      if(!part||typeof part!=="object")return "";
      const block=part as Record<string,unknown>;
      if(typeof block.text==="string")return block.text;
      const kind=String(block.type??"content");
      if(kind==="image"||kind==="image_url"||kind==="input_image")return "[Image content was analysed separately and is omitted from the text-only agent history.]";
      return "[Non-text "+kind+" content omitted from the model history.]";
    }).filter(Boolean).join("\n");
  }
  try{return JSON.stringify(content);}catch{return String(content);}
}

/** Strip provider-specific content blocks without losing LangGraph tool-call history. */
function sanitizeModelHistory(messages:BaseMessage[],preserveProviderMetadata=false):BaseMessage[]{
  return messages.map(message=>{
    const content=modelSafeContent(message.content);
    const metadata={
      ...(preserveProviderMetadata?{
        additional_kwargs:message.additional_kwargs,
        response_metadata:message.response_metadata
      }:{}),
      name:message.name,
      id:message.id
    };
    if(message instanceof AIMessage){
      // Keep provider metadata intact: Gemini uses opaque thought signatures in
      // tool-call metadata to validate the next step of a multi-turn tool cycle.
      return new AIMessage({
        ...metadata,
        content,
        tool_calls:message.tool_calls??[],
        invalid_tool_calls:[],
        ...(preserveProviderMetadata?{usage_metadata:message.usage_metadata}:{})
      });
    }
    if(message instanceof ToolMessage){
      return new ToolMessage({
        ...metadata,
        content,
        tool_call_id:message.tool_call_id,
        status:message.status,
        artifact:message.artifact
      });
    }
    if(message instanceof SystemMessage)return new SystemMessage({...metadata,content});
    return new HumanMessage({...metadata,content});
  });
}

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
  const toolCompatibilityFailure=/((tool|function call|function declaration).{0,90}(not supported|unsupported|not implemented|unavailable|invalid|malformed|could not be parsed))|((does not support|doesn't support).{0,50}(tool|function calling))|(malformed.{0,60}(tool|function call|function declaration))|(invalid.{0,60}(tool|function call|function declaration))/i.test(message);
  const contentBlockCompatibility=/messages\.\d+.*content\.\d+\.type|content\.\d+\.type.*(allowed values|one of)/i.test(message);
  const providerContextCompatibility=/thought[\s_-]*signature/i.test(message);
  const modelAvailabilityFailure=/model.{0,80}(not found|unavailable|unsupported|does not exist|not enabled)|(?:not found|unavailable|unsupported).{0,80}model/i.test(message);
  const transientTransportFailure=error instanceof TypeError||/fetch failed|socket hang up|econnreset|econnrefused|etimedout|eai_again|network error|connection reset|stream.*(closed|interrupted)|premature close|request aborted/i.test(message);
  if(status===401||status===403||status===400&&!toolCompatibilityFailure&&!contentBlockCompatibility&&!providerContextCompatibility&&!modelAvailabilityFailure||/invalid api key|unauthorized|permission denied|invalid argument|malformed request/.test(message))return false;
  return transientTransportFailure||toolCompatibilityFailure||contentBlockCompatibility||providerContextCompatibility||/empty model response|did not return a message/i.test(message)||[404,408,409,429,500,502,503,504].includes(status)
    ||modelAvailabilityFailure||/overloaded|rate.?limit|resource exhausted|temporarily unavailable/.test(message);
}

/**
 * Groq candidates provide same-provider failover for chat and coding.
 * Gemini is deliberately excluded here and is used only by the Live engine.
 * If a streaming candidate fails after producing text, reset before retrying.
 */
export function createTutorAgent(
  candidates:TutorModelCandidate[],
  tools:StructuredTool[],
  emitToken:(token:string)=>void,
  emitStatus?:(label:string,kind?:string,detail?:string)=>void,
  resetResponse?:()=>void,
  completionApproved?:()=>boolean,
  onUsage?:(event:ModelTokenUsage&{provider:"Groq"|"Gemini";model:string})=>Promise<void>|void
){
  let agentRound=0;
  let completionReviewAttempts=0;
  const callBrain=async(state:typeof MessagesAnnotation.State,config:RunnableConfig)=>{
    const followUp=agentRound++>0;
    emitStatus?.(followUp?"Reviewing retrieved information":"Thinking through your request",followUp?"reviewing":"thinking",followUp?"Connecting the retrieved material to your question":"Working through your request and available context");
    let lastError:unknown;
    for(let index=0;index<candidates.length;index++){
      const candidate=candidates[index];
      let aggregate:AIMessageChunk|undefined;
      let emittedVisibleText=false,attemptStarted=false,usageRecorded=false;
      const recordAttemptUsage=async()=>{
        if(!attemptStarted||usageRecorded)return;
        usageRecorded=true;
        if(!onUsage)return;
        const usage=readModelTokenUsage(aggregate??{});
        try{await onUsage({...usage,provider:candidate.provider,model:candidate.modelId});}
        catch(error){emitStatus?.("Usage telemetry unavailable","warning",error instanceof Error?error.message:"Provider usage could not be recorded.");}
      };
      try{
        const groqModel=candidate.model as typeof candidate.model & {bindTools?:(toolset:StructuredTool[],options?:{parallel_tool_calls?:boolean})=>typeof candidate.model};
        const toolOptions=/gpt-oss/i.test(candidate.modelId)?{parallel_tool_calls:false}:{};
        const runnable=tools.length?groqModel.bindTools?.(tools,toolOptions):candidate.model;
        if(!runnable)throw new Error(candidate.provider+" model "+candidate.modelId+" cannot attach the requested Tutor tools.");
        attemptStarted=true;
        const modelMessages=sanitizeModelHistory(state.messages,candidate.provider==="Gemini");
        const systemIndex=modelMessages.findIndex(message=>message instanceof SystemMessage);
        if(systemIndex<0)modelMessages.unshift(new SystemMessage(TUTOR_IDENTITY_POLICY));
        else modelMessages[systemIndex]=new SystemMessage(modelSafeContent(modelMessages[systemIndex].content)+"\n\n"+TUTOR_IDENTITY_POLICY);
        for await(const chunk of await runnable.stream(modelMessages,{signal:config.signal})){
          aggregate=aggregate?aggregate.concat(chunk):chunk;
          const delta=textDelta(chunk.content);
          if(delta){emittedVisibleText=true;emitToken(delta);}
        }
        if(!aggregate)throw new Error("The assistant did not return a message.");
        const invalidToolCalls=aggregate.invalid_tool_calls??[];
        if(invalidToolCalls.length>0){
          const detail=invalidToolCalls.slice(0,3).map(call=>call.error||call.name||"invalid tool call").join("; ");
          throw new Error(candidate.provider+" model returned malformed tool calls: "+detail);
        }
        if(!textDelta(aggregate.content).trim()&&(aggregate.tool_calls?.length??0)===0){
          throw new Error("Empty model response: the Groq model returned neither user-facing text nor a valid tool call.");
        }
        await recordAttemptUsage();
        return {messages:[new AIMessage({
          content:modelSafeContent(aggregate.content),
          tool_calls:aggregate.tool_calls??[],
          invalid_tool_calls:aggregate.invalid_tool_calls??[],
          additional_kwargs:aggregate.additional_kwargs??{},
          response_metadata:aggregate.response_metadata??{},
          usage_metadata:aggregate.usage_metadata
        })]};
      }catch(error){
        lastError=error;
        await recordAttemptUsage();
        const failureStatus=Number((error as {status?:number;statusCode?:number}|null)?.status
          ??(error as {statusCode?:number}|null)?.statusCode??0);
        const failureMessage=error instanceof Error?error.message.toLowerCase():"";
        const providerAuthenticationFailure=[401,403].includes(failureStatus)
          ||/invalid api key|unauthorized|authentication failed|permission denied/.test(failureMessage);
        const nextProviderIndex=candidates.findIndex((entry,nextIndex)=>nextIndex>index&&entry.provider!==candidate.provider);
        if(config.signal?.aborted||index===candidates.length-1
          ||(!retryableModelError(error)&&!(providerAuthenticationFailure&&nextProviderIndex>=0)))throw error;
        // Invalid credentials or provider permissions affect every model on that
        // provider. Skip its remaining candidates and move to the other provider.
        if(providerAuthenticationFailure&&nextProviderIndex>=0)index=nextProviderIndex-1;
        if(emittedVisibleText){
          if(!resetResponse)throw error;
          resetResponse();
        }
        const next=candidates[index+1];
        emitStatus?.(next.provider!==candidate.provider
          ?"Switching to another available Tutor engine"
          :"Trying another available Tutor engine","switching",
          candidate.provider+" "+candidate.modelId+" did not finish this step. Retrying with "+next.provider+" "+next.modelId+".");
      }
    }
    throw lastError??new Error("No available AI model could complete the request.");
  };

  const reviewTaskCompletion=async()=>{
    completionReviewAttempts++;
    if(completionReviewAttempts>4)throw new Error("Tutor X paused after four completion-review attempts because the acceptance checklist was still incomplete. All staged changes have been preserved in task history.");
    resetResponse?.();
    emitStatus?.("Checking task completion","reviewing","The implementation is being checked against the user's acceptance criteria before Tutor X finishes.");
    return {messages:[new SystemMessage(
      "COMPLETION REVIEW REQUIRED: You tried to finish without an accepted finish_task tool result. Continue the actual work; do not repeat a final summary. Inspect the workspace and make any remaining changes. After your last write, use read_file with full=true on every changed file. Then call finish_task with a concrete checklist of the user's requirements, each marked complete only when supported by tool evidence, and an empty remaining list. If anything remains incomplete, keep working. Do not claim terminal tests ran unless the client provided their real output."
    )]};
  };

  const toolNode=new ToolNode(tools,{handleToolErrors:true});
  const runTools=async(state:typeof MessagesAnnotation.State,config:RunnableConfig)=>{
    const latest=state.messages.at(-1) as AIMessage|undefined;
    const calls=latest?.tool_calls??[];
    for(const call of calls)emitStatus?.("Running tool: "+call.name,"tool",JSON.stringify(call.args??{}).slice(0,700));
    const result=await toolNode.invoke(state,config);
    const outputs=(result as {messages?:Array<{name?:string;status?:string;content?:unknown}>}).messages??[];
    outputs.forEach((message,index)=>{
      const call=calls[index],name=message.name??call?.name??"Tool",failed=message.status==="error";
      const detail=textDelta(message.content).slice(0,900);
      emitStatus?.(failed?"Tool failed: "+name:"Tool completed: "+name,failed?"error":"tool-complete",detail||(failed?"The tool returned an error.":"Tool finished successfully."));
    });
    return result;
  };
  return new StateGraph(MessagesAnnotation)
    .addNode("agent",callBrain)
    .addNode("tools",runTools)
    .addNode("completion_review",reviewTaskCompletion)
    .addEdge(START,"agent")
    .addConditionalEdges("agent",(state)=>{
      const latest=state.messages.at(-1) as AIMessage|undefined;
      if((latest?.tool_calls?.length??0)>0)return "tools";
      if(completionApproved&&!completionApproved())return "completion_review";
      return END;
    },["tools","completion_review",END])
    .addEdge("tools","agent")
    .addEdge("completion_review","agent")
    .compile();
}
