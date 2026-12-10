import "server-only";
import {Redis} from "@upstash/redis";
import {env} from "@/lib/config/env";

let redis:Redis|null|undefined;
const memoryCache=new Map<string,{value:unknown;expiresAt:number}>();
const inFlight=new Map<string,Promise<unknown>>();
const MAX_MEMORY_ENTRIES=256;

export function getCache():Redis|null{
  if(redis!==undefined)return redis;
  redis=env.upstashUrl&&env.upstashToken?new Redis({url:env.upstashUrl,token:env.upstashToken}):null;
  return redis;
}
export function getRedisClient():Redis|null{return getCache();}

function readMemory<T>(key:string):T|undefined{
  const entry=memoryCache.get(key);
  if(!entry)return undefined;
  if(entry.expiresAt<=Date.now()){memoryCache.delete(key);return undefined;}
  // Refresh insertion order so the least-recently-used entry is evicted first.
  memoryCache.delete(key);memoryCache.set(key,entry);
  return entry.value as T;
}
function writeMemory(key:string,value:unknown,ttlSeconds:number){
  memoryCache.delete(key);
  memoryCache.set(key,{value,expiresAt:Date.now()+Math.max(1,ttlSeconds)*1000});
  while(memoryCache.size>MAX_MEMORY_ENTRIES){
    const oldest=memoryCache.keys().next().value;
    if(oldest===undefined)break;
    memoryCache.delete(oldest);
  }
}

export async function cached<T>(key:string,ttlSeconds:number,load:()=>Promise<T>):Promise<T>{
  const memoryHit=readMemory<T>(key);
  if(memoryHit!==undefined)return memoryHit;
  const existing=inFlight.get(key);
  if(existing)return existing as Promise<T>;

  const task=(async()=>{
    const store=getCache();
    if(store){
      try{
        const hit=await store.get<T>(key);
        if(hit!==null&&hit!==undefined){writeMemory(key,hit,ttlSeconds);return hit;}
      }catch{}
    }
    const value=await load();
    writeMemory(key,value,ttlSeconds);
    if(store){try{await store.set(key,value,{ex:ttlSeconds});}catch{}}
    return value;
  })();
  inFlight.set(key,task);
  try{return await task;}
  finally{if(inFlight.get(key)===task)inFlight.delete(key);}
}
