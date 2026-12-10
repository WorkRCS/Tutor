import "server-only";
import { AIMessage, type AIMessageChunk } from "@langchain/core/messages";
import { END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { ToolNode, toolsCondition } from "@langchain/langgraph/prebuilt";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredTool } from "@langchain/core/tools";
import type { RunnableConfig } from "@langchain/core/runnables";

function textDelta(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => {
    if (typeof part === "string") return part;
    if (part && typeof part === "object" && "text" in part) {
      return String((part as { text: unknown }).text);
    }
    return "";
  }).join("");
}

/**
 * Stateful Tutor agent:
 * model -> conditional tool execution -> model (repeat until final answer).
 * LLM deltas are forwarded while the graph runs; ToolNode handles execution.
 */
export function createTutorAgent(
  model: BaseChatModel,
  tools: StructuredTool[],
  emitToken: (token: string) => void,
) {
  const callBrain = async (state: typeof MessagesAnnotation.State, config: RunnableConfig) => {
    if (typeof model.bindTools !== "function") {
      throw new Error("The configured AI model does not support tool calling.");
    }
    const runnable = model.bindTools(tools);
    let aggregate: AIMessageChunk | undefined;

    for await (const chunk of await runnable.stream(state.messages, { signal: config.signal })) {
      aggregate = aggregate ? aggregate.concat(chunk) : chunk;
      const delta = textDelta(chunk.content);
      if (delta) emitToken(delta);
    }

    if (!aggregate) throw new Error("The assistant did not return a message.");
    const finalMessage = new AIMessage({
      content: aggregate.content,
      tool_calls: aggregate.tool_calls ?? [],
      invalid_tool_calls: aggregate.invalid_tool_calls ?? [],
      additional_kwargs: aggregate.additional_kwargs ?? {},
      response_metadata: aggregate.response_metadata ?? {},
    });
    return { messages: [finalMessage] };
  };

  return new StateGraph(MessagesAnnotation)
    .addNode("agent", callBrain)
    .addNode("tools", new ToolNode(tools))
    .addEdge(START, "agent")
    .addConditionalEdges("agent", toolsCondition, ["tools", END])
    .addEdge("tools", "agent")
    .compile();
}