import "server-only";
import {MongoClient,GridFSBucket,ObjectId,type Db,type Collection,type Document} from "mongodb";
import {env,requireEnv} from "@/lib/config/env";
import type {ChatMessage,GeneratedImage} from "@/lib/types";

interface ConversationDocument extends Document {
  id:string;
  title:string;
  messages:ChatMessage[];
  createdAt:Date;
  updatedAt?:Date;
}
interface GeneratedImageDocument extends Document,GeneratedImage {
  fileId:ObjectId;
  conversationId:string;
}

declare global{var _tutorMongoPromise:Promise<MongoClient>|undefined;}
let productionClientPromise:Promise<MongoClient>|undefined;
let imageIndexPromise:Promise<void>|undefined;

function getClientPromise(){
  const uri=requireEnv(env.mongodbUri,"MONGODB_URI");
  if(process.env.NODE_ENV==="development"){
    if(!global._tutorMongoPromise){
      const promise=new MongoClient(uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000}).connect();
      global._tutorMongoPromise=promise;
      void promise.catch(()=>{if(global._tutorMongoPromise===promise)global._tutorMongoPromise=undefined;});
    }
    return global._tutorMongoPromise;
  }
  if(!productionClientPromise){
    const promise=new MongoClient(uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000}).connect();
    productionClientPromise=promise;
    void promise.catch(()=>{if(productionClientPromise===promise)productionClientPromise=undefined;});
  }
  return productionClientPromise;
}
export async function getDatabase():Promise<Db>{
  const client=await getClientPromise();
  return client.db(env.mongodbDbName);
}
export async function conversationsCollection():Promise<Collection<ConversationDocument>>{
  return (await getDatabase()).collection<ConversationDocument>("conversations");
}
async function generatedImagesCollection():Promise<Collection<GeneratedImageDocument>>{
  const collection=(await getDatabase()).collection<GeneratedImageDocument>("generated_images");
  if(!imageIndexPromise){
    const promise=collection.createIndex({conversationId:1,createdAt:-1}).then(()=>undefined);
    imageIndexPromise=promise;
    void promise.catch(()=>{if(imageIndexPromise===promise)imageIndexPromise=undefined;});
  }
  await imageIndexPromise;
  return collection;
}
function generatedImagesBucket(db:Db){
  return new GridFSBucket(db,{bucketName:"tutor_generated_images"});
}
export async function loadConversation(id:string){
  return (await conversationsCollection()).findOne<ConversationDocument>({id});
}
export async function truncateConversationFromMessage(id:string,messageId:string){
  const collection=await conversationsCollection();
  const conversation=await collection.findOne({id},{projection:{messages:1}});
  if(!conversation)return false;
  const index=(conversation.messages??[]).findIndex(message=>message.id===messageId);
  if(index<0)return false;
  const retained=conversation.messages.slice(0,index);
  const firstUser=retained.find(message=>message.role==="user");
  const title=firstUser?.content?.trim().slice(0,72)??"";
  const result=await collection.updateOne(
    {id,"messages.id":messageId},
    {$set:{messages:retained,title,updatedAt:new Date()}}
  );
  return result.modifiedCount===1;
}

export async function appendConversationMessage(id:string,title:string,message:ChatMessage){
  const collection=await conversationsCollection();
  const now=new Date();
  await collection.updateOne(
    {id},
    [{
      $set:{
        id:{$ifNull:["$id",{$literal:id}]},
        title:{$literal:title},
        createdAt:{$ifNull:["$createdAt",now]},
        updatedAt:now,
        messages:{$concatArrays:[{$ifNull:["$messages",[]]},[{$literal:message}]]}
      }
    }],
    {upsert:true}
  );
}
export async function storeGeneratedImage(image:GeneratedImage,conversationId:string,buffer:Buffer):Promise<GeneratedImage>{
  const db=await getDatabase();
  const bucket=generatedImagesBucket(db);
  const upload=bucket.openUploadStream(image.filename,{
    contentType:image.mimeType,
    metadata:{imageId:image.id,conversationId}
  });
  await new Promise<void>((resolve,reject)=>{
    upload.once("error",reject);
    upload.once("finish",resolve);
    upload.end(buffer);
  });
  try{
    const {dataUrl:_dataUrl,...stored}=image;
    await (await generatedImagesCollection()).insertOne({...stored,conversationId,fileId:upload.id as ObjectId});
    return stored;
  }catch(error){
    try{await bucket.delete(upload.id as ObjectId);}catch{}
    throw error;
  }
}
export async function loadGeneratedImage(id:string):Promise<{image:GeneratedImage;buffer:Buffer;conversationId:string}|null>{
  const record=await (await generatedImagesCollection()).findOne({id});
  if(!record)return null;
  const chunks:Buffer[]=[];
  const stream=generatedImagesBucket(await getDatabase()).openDownloadStream(record.fileId);
  for await(const chunk of stream)chunks.push(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk));
  const {fileId:_fileId,conversationId,...image}=record;
  return {image,buffer:Buffer.concat(chunks),conversationId};
}
export async function deleteGeneratedImagesForConversation(conversationId:string){
  const collection=await generatedImagesCollection();
  const records=await collection.find({conversationId}).toArray();
  const bucket=generatedImagesBucket(await getDatabase());
  await Promise.all(records.map(async record=>{try{await bucket.delete(record.fileId);}catch{}}));
  if(records.length)await collection.deleteMany({conversationId});
}
export async function deleteConversation(id:string){
  await deleteGeneratedImagesForConversation(id);
  return (await conversationsCollection()).deleteOne({id});
}
export async function listConversations(limit=40){
  return (await conversationsCollection()).find({},{
    projection:{id:1,title:1,createdAt:1,updatedAt:1}
  }).sort({updatedAt:-1}).limit(limit).toArray();
}
