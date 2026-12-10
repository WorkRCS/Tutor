import "server-only";
export const env={
  groqApiKey:process.env.GROQ_API_KEY??"",
  groqModel:process.env.GROQ_MODEL??"",
  geminiChatModel:process.env.GEMINI_CHAT_MODEL??"",
  groqVisionModel:process.env.GROQ_VISION_MODEL??"",
  tavilyApiKey:process.env.TAVILY_API_KEY??"",
  geminiApiKey:process.env.GEMINI_API_KEY??"",
  geminiLiveModel:process.env.GEMINI_LIVE_MODEL||"",
  geminiDocumentModel:process.env.GEMINI_DOCUMENT_MODEL||"",
  mongodbUri:process.env.MONGODB_URI??"",
  mongodbDbName:process.env.MONGODB_DB_NAME??"tutor",
  cloudflareAccountId:process.env.CLOUDFLARE_ACCOUNT_ID??"",
  cloudflareApiToken:process.env.CLOUDFLARE_API_TOKEN??"",
  cloudflareAccountId:process.env.CLOUDFLARE_ACCOUNT_ID??"",
  cloudflareApiToken:process.env.CLOUDFLARE_API_TOKEN??"",
  upstashUrl:process.env.UPSTASH_REDIS_REST_URL??"",
  upstashToken:process.env.UPSTASH_REDIS_REST_TOKEN??""
};
export function requireEnv(value:string,key:string):string{if(!value)throw new Error("Missing required environment variable: "+key);return value;}