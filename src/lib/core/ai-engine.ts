import "server-only";
import {ChatGroq} from "@langchain/groq";
import {env,requireEnv} from "@/lib/config/env";
export function getAIEngine(){
  return new ChatGroq({
    apiKey:requireEnv(env.groqApiKey,"GROQ_API_KEY"),
    model:env.groqModel,
    temperature:0.35,
    maxTokens:4096
  });
}