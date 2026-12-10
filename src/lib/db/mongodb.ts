import "server-only";
import {MongoClient,type Db,type Collection} from "mongodb";
import {env,requireEnv} from "@/lib/config/env";
import type {ChatMessage} from "@/lib/types";
declare global{var _tutorMongoPromise:Promise<MongoClient>|undefined;}
let productionClientPromise:Promise<MongoClient>|undefined;
function getClientPromise(){
  const uri=requireEnv(env.mongodbUri,"MONGODB_URI");
  if(process.env.NODE_ENV==="development"){
    if(!global._tutorMongoPromise)global._tutorMongoPromise=new MongoClient(uri).connect();
    return global._tutorMongoPromise;
  }
  if(!productionClientPromise)productionClientPromise=new MongoClient(uri).connect();
  return productionClientPromise;
}
export async function getDatabase():Promise<Db>{const client=await getClientPromise();return client.db(env.mongodbDbName);}
export async function conversationsCollection():Promise<Collection>{return (await getDatabase()).collection("conversations");}
export async function loadConversation(id:string){return (await conversationsCollection()).findOne<{id:string;title:string;messages:ChatMessage[]}>({id});}
export async function appendConversationMessage(id:string,title:string,message:ChatMessage){
  const collection=await conversationsCollection();
  await collection.updateOne({id},{$setOnInsert:{id,title,createdAt:new Date(),messages:[]},$set:{updatedAt:new Date(),title},$push:{messages:message}},{upsert:true});
}
export async function listConversations(limit=40){
  return (await conversationsCollection()).find({}, {projection:{id:1,title:1,createdAt:1,updatedAt:1}}).sort({updatedAt:-1}).limit(limit).toArray();
}