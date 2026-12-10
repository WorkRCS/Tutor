import "server-only";
import {MongoClient,GridFSBucket,ObjectId,type Db,type Collection,type Document} from "mongodb";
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
export async function saveGeneratedImage(input:{bytes:Buffer;filename:string;contentType:string;metadata:Record<string,unknown>}){
  const bucket=new GridFSBucket(await getDatabase(),{bucketName:"generated_images"});
  const id=new ObjectId();
  await new Promise<void>((resolve,reject)=>{
    const stream=bucket.openUploadStreamWithId(id,input.filename,{contentType:input.contentType,metadata:input.metadata});
    stream.once("finish",()=>resolve());stream.once("error",reject);stream.end(input.bytes);
  });
  return id.toHexString();
}
export async function readGeneratedImage(id:string){
  if(!ObjectId.isValid(id))return null;
  const db=await getDatabase();const bucket=new GridFSBucket(db,{bucketName:"generated_images"});
  const file=await db.collection("generated_images.files").findOne({_id:new ObjectId(id)});
  if(!file)return null;
  const chunks:Buffer[]=[];
  for await(const chunk of bucket.openDownloadStream(new ObjectId(id)))chunks.push(Buffer.from(chunk));
  return {bytes:Buffer.concat(chunks),contentType:String(file.contentType??"image/png"),filename:String(file.filename??"tutor-image.png"),metadata:file.metadata??{}};
}
