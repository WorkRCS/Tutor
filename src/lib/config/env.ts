import "server-only";
export const env={
  groqApiKey:process.env.GROQ_API_KEY??"",
  groqModel:process.env.GROQ_MODEL??"openai/gpt-oss-20b",
  groqVisionModel:process.env.GROQ_VISION_MODEL??"qwen/qwen3.8-27b",
  tavilyApiKey:process.env.TAVILY_API_KEY??"",
  geminiApiKey:process.env.GEMINI_API_KEY??"",
  geminiLiveModel:(process.env.GEMINI_LIVE_MODEL==="gemini-4-live"?"gemini-3.8-live":process.env.GEMINI_LIVE_MODEL)||"gemini-3.8-live",
  geminiDocumentModel:process.env.GEMINI_DOCUMENT_MODEL||"gemini-3.8-flash",
  mongodbUri:process.env.MONGODB_URI??"",
  mongodbDbName:process.env.MONGODB_DB_NAME??"tutor",
  upstashUrl:process.env.UPSTASH_REDIS_REST_URL??"",
  upstashToken:process.env.UPSTASH_REDIS_REST_TOKEN??""
};
export function requireEnv(value:string,key:string):string{if(!value)throw new Error("Missing required environment variable: "+key);return value;}