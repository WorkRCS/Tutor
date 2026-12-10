import "server-only";
import {Redis} from "@upstash/redis";
import {env} from "@/lib/config/env";
let redis:Redis|null|undefined;
export function getCache():Redis|null{
  if(redis!==undefined)return redis;
  redis=env.upstashUrl&&env.upstashToken?new Redis({url:env.upstashUrl,token:env.upstashToken}):null;
  return redis;
}
export function getRedisClient():Redis|null{return getCache();}
export async function cached<T>(key:string,ttlSeconds:number,load:()=>Promise<T>):Promise<T>{
  const store=getCache();if(!store)return load();
  try{const hit=await store.get<T>(key);if(hit!==null&&hit!==undefined)return hit;}catch{}
  const value=await load();try{await store.set(key,value,{ex:ttlSeconds});}catch{}
  return value;
}