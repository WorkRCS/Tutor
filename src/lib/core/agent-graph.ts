import "server-only";
import { END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { ToolNode, toolsCondition } from "@langchain/langgraph/prebuilt";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredTool } from "@langchain/core/tools";

/**
 * Tutor's stateful agent loop:
 * model -> conditional tool execution -> model (repeat until a final answer).
 * LangGraph owns the loop and enforces the recursion limit at invocation time.
 */
export function createTutorAgent(model: BaseChatModel, tools: StructuredTool[]) {
  const callBrain = async (state: typeof MessagesAnnotation.State) => {
    const response = await model.bindTools(tools).invoke(state.messages);
    return { messages: [response] };
  };

  return new StateGraph(MessagesAnnotation)
    .addNode("agent", callBrain)
    .addNode("tools", new ToolNode(tools))
    .addEdge(START, "agent")
    .addConditionalEdges("agent", toolsCondition, ["tools", END])
    .addEdge("tools", "agent")
    .compile();
}