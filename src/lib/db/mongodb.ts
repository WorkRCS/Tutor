import "server-only";
import {MongoClient,type Db,type Collection,type Document} from "mongodb";
import {env,requireEnv} from "@/lib/config/env";
import type {ChatMessage} from "@/lib/types";
interface ConversationDocument extends Document {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: Date;
  updatedAt?: Date;
}
declare global{var _tutorMongoPromise:Promise<MongoClient>|undefined;}
let productionClientPromise:Promise<MongoClient>|undefined;
function getClientPromise(){
  const uri=requireEnv(env.mongodbUri,"MONGODB_URI");
  if(process.env.NODE_ENV==="development"){
    if(!global._tutorMongoPromise){
      const promise=new MongoClient(uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000}).connect();
      global._tutorMongoPromise=promise;
      void promise.catch(()=>{
        if(global._tutorMongoPromise===promise)global._tutorMongoPromise=undefined;
      });
    }
    return global._tutorMongoPromise;
  }
  if(!productionClientPromise){
    const promise=new MongoClient(uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000}).connect();
    productionClientPromise=promise;
    void promise.catch(()=>{
      if(productionClientPromise===promise)productionClientPromise=undefined;
    });
  }
  return productionClientPromise;
}
export async function getDatabase():Promise<Db>{const client=await getClientPromise();return client.db(env.mongodbDbName);}
export async function conversationsCollection():Promise<Collection<ConversationDocument>>{return (await getDatabase()).collection<ConversationDocument>("conversations");}
export async function loadConversation(id:string){return (await conversationsCollection()).findOne<ConversationDocument>({id});}
export async function appendConversationMessage(id:string,title:string,message:ChatMessage){
  const collection=await conversationsCollection();
  const now = new Date();
  await collection.updateOne(
    { id },
    [{
      $set: {
        id: { $ifNull: ["$id", { $literal: id }] },
        title: { $literal: title },
        createdAt: { $ifNull: ["$createdAt", now] },
        updatedAt: now,
        messages: {
          $concatArrays: [
            { $ifNull: ["$messages", []] },
            [{ $literal: message }]
          ]
        }
      }
    }],
    { upsert: true }
  );
}
export async function deleteConversation(id:string){
  return (await conversationsCollection()).deleteOne({id});
}
export async function listConversations(limit=40){
  return (await conversationsCollection()).find({}, {projection:{id:1,title:1,createdAt:1,updatedAt:1}}).sort({updatedAt:-1}).limit(limit).toArray();
}