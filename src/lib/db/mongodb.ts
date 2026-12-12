import "server-only";
import {MongoClient,GridFSBucket,ObjectId,type Db,type Collection,type Document,type Filter} from "mongodb";
import {env,requireEnv} from "@/lib/config/env";
import type {ChatMessage,GeneratedImage} from "@/lib/types";

interface ConversationDocument extends Document {
  id:string;
  title:string;
  workspace?:"chat"|"edu";
  messages:ChatMessage[];
  createdAt:Date;
  updatedAt?:Date;
}
export type ConversationWorkspace="chat"|"edu";
function workspaceFilter(workspace:ConversationWorkspace):Filter<ConversationDocument>{
  return workspace==="edu"?{workspace:"edu"}:{$or:[{workspace:"chat"},{workspace:{$exists:false}}]};
}
interface GeneratedImageDocument extends Document,GeneratedImage {
  fileId:ObjectId;
  conversationId:string;
}

declare global{var _tutorMongoPromise:Promise<MongoClient>|undefined;}
let productionClientPromise:Promise<MongoClient>|undefined;
let imageIndexPromise:Promise<void>|undefined;
let tutorUsageIndexPromise:Promise<void>|undefined;

export interface TutorUsageRecord extends Document {
  id:string;
  ownerId:string;
  source:"chat"|"edu"|"code"|"live"|"image"|"transcription";
  provider:"Groq"|"Gemini"|"Cloudflare Workers AI";
  model:string;
  status:"reported"|"partial"|"unreported";
  inputTokens:number|null;
  outputTokens:number|null;
  otherTokens:number|null;
  totalTokens:number|null;
  cachedInputTokens:number|null;
  billableUnits:number|null;
  billableUnit:"neurons"|null;
  durationSeconds:number|null;
  occurredAt:Date;
}
export type TutorUsageTotals={
  inputTokens:number;
  outputTokens:number;
  otherTokens:number;
  totalTokens:number;
  cachedInputTokens:number;
  inputTokenReports:number;
  outputTokenReports:number;
  otherTokenReports:number;
  totalTokenReports:number;
  cachedInputTokenReports:number;
  reportedRequests:number;
  partialRequests:number;
  unreportedRequests:number;
  requests:number;
  imageRequests:number;
  imageNeuronUnits:number;
  imageNeuronReports:number;
  transcriptionRequests:number;
  transcriptionSeconds:number;
  transcriptionDurationReports:number;
};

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
export async function loadConversation(id:string,workspace:ConversationWorkspace="chat"){
  return (await conversationsCollection()).findOne<ConversationDocument>({id,...workspaceFilter(workspace)});
}
export async function truncateConversationFromMessage(id:string,messageId:string,workspace:ConversationWorkspace="chat"){
  const collection=await conversationsCollection();
  const filter:Filter<ConversationDocument>={id,...workspaceFilter(workspace)};
  const conversation=await collection.findOne(filter,{projection:{messages:1}});
  if(!conversation)return false;
  const index=(conversation.messages??[]).findIndex(message=>message.id===messageId);
  if(index<0)return false;
  const retained=conversation.messages.slice(0,index);
  const firstUser=retained.find(message=>message.role==="user");
  const title=firstUser?.content?.trim().slice(0,72)??"";
  const result=await collection.updateOne(
    {...filter,"messages.id":messageId},
    {$set:{messages:retained,title,updatedAt:new Date()}}
  );
  return result.modifiedCount===1;
}

export async function appendConversationMessage(id:string,title:string,message:ChatMessage,workspace:ConversationWorkspace="chat"){
  const collection=await conversationsCollection();
  const now=new Date();
  await collection.updateOne(
    {id,...workspaceFilter(workspace)},
    [{
      $set:{
        id:{$ifNull:["$id",{$literal:id}]},
        workspace:{$literal:workspace},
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
    const stored=Object.fromEntries(Object.entries(image).filter(([key])=>key!=="dataUrl")) as GeneratedImage;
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
  const {conversationId}=record;
  const image=Object.fromEntries(Object.entries(record).filter(([key])=>key!=="fileId"&&key!=="conversationId"&&key!=="_id")) as GeneratedImage;
  return {image,buffer:Buffer.concat(chunks),conversationId};
}
export async function deleteGeneratedImagesForConversation(conversationId:string){
  const collection=await generatedImagesCollection();
  const records=await collection.find({conversationId}).toArray();
  const bucket=generatedImagesBucket(await getDatabase());
  await Promise.all(records.map(async record=>{try{await bucket.delete(record.fileId);}catch{}}));
  if(records.length)await collection.deleteMany({conversationId});
}
export async function deleteConversation(id:string,workspace:ConversationWorkspace="chat"){
  const result=await (await conversationsCollection()).deleteOne({id,...workspaceFilter(workspace)});
  if(result.deletedCount)await deleteGeneratedImagesForConversation(id);
  return result;
}
export async function listConversations(limit=40,workspace:ConversationWorkspace="chat"){
  return (await conversationsCollection()).find(workspaceFilter(workspace),{
    projection:{id:1,title:1,workspace:1,createdAt:1,updatedAt:1}
  }).sort({updatedAt:-1}).limit(limit).toArray();
}


export type CodeTaskMessage={id:string;role:"user"|"assistant";content:string;createdAt?:string};
export type CodeTaskStep={id:string;label:string;detail?:string;kind:string;status:"active"|"complete"|"error"};
export type CodeTaskOperation={type:"write";path:string;content:string;created:boolean;saved?:boolean}|{type:"delete";path:string}|{type:"mkdir";path:string;saved?:boolean};
export type CodeTaskSnapshotFile={path:string;content:string;size:number};
export interface CodeTaskDocument extends Document {
  id:string;
  ownerId:string;
  title:string;
  projectRoot:string;
  status:"running"|"complete"|"error"|"applied";
  messages:CodeTaskMessage[];
  steps:CodeTaskStep[];
  snapshot:CodeTaskSnapshotFile[];
  operations:CodeTaskOperation[];
  testResults:Array<{script:string;ok:boolean;exitCode:number;output:string}>;
  createdAt:Date;
  updatedAt:Date;
}
async function codeTasksCollection():Promise<Collection<CodeTaskDocument>>{
  return (await getDatabase()).collection<CodeTaskDocument>("code_tasks");
}
export async function saveCodeTask(task:Omit<CodeTaskDocument,"createdAt"|"updatedAt">){
  const collection=await codeTasksCollection(),now=new Date();
  await collection.updateOne(
    {id:task.id},
    {$set:{...task,updatedAt:now},$setOnInsert:{createdAt:now}},
    {upsert:true}
  );
}
export async function listCodeTasks(ownerId:string,limit=40){
  return (await codeTasksCollection()).find({ownerId},{
    projection:{id:1,title:1,projectRoot:1,status:1,updatedAt:1,createdAt:1,operations:1}
  }).sort({updatedAt:-1}).limit(Math.max(1,Math.min(100,limit))).toArray();
}
export async function loadCodeTask(id:string,ownerId:string){
  return (await codeTasksCollection()).findOne({id,ownerId});
}
export async function deleteCodeTask(id:string,ownerId:string){
  return (await codeTasksCollection()).deleteOne({id,ownerId});
}

export async function storeTutorDiagnostic(id:string,stage:string,message:string,status=0){
  const collection=(await getDatabase()).collection("tutor_diagnostics");
  await collection.updateOne({id},{$set:{id,stage,message,status,createdAt:new Date()}},{upsert:true});
}
export async function loadTutorDiagnostic(id:string){
  return (await getDatabase()).collection("tutor_diagnostics").findOne(
    {id},
    {projection:{_id:0,id:1,stage:1,message:1,status:1,createdAt:1}}
  );
}

async function tutorUsageCollection():Promise<Collection<TutorUsageRecord>>{
  const collection=(await getDatabase()).collection<TutorUsageRecord>("tutor_token_usage");
  if(!tutorUsageIndexPromise){
    const promise=Promise.all([
      collection.createIndex({id:1},{unique:true}),
      collection.createIndex({ownerId:1,occurredAt:-1})
    ]).then(()=>undefined);
    tutorUsageIndexPromise=promise;
    void promise.catch(()=>{if(tutorUsageIndexPromise===promise)tutorUsageIndexPromise=undefined;});
  }
  await tutorUsageIndexPromise;
  return collection;
}

export async function recordTutorUsage(record:TutorUsageRecord){
  const collection=await tutorUsageCollection();
  await collection.updateOne({id:record.id},{$setOnInsert:record},{upsert:true});
}

export async function recordTutorUsageEvent(event:{
  id?:string;
  ownerId:string;
  source:TutorUsageRecord["source"];
  provider:TutorUsageRecord["provider"];
  model:string;
  status:TutorUsageRecord["status"];
  inputTokens:number|null;
  outputTokens:number|null;
  otherTokens:number|null;
  totalTokens:number|null;
  cachedInputTokens:number|null;
  billableUnits:number|null;
  billableUnit:TutorUsageRecord["billableUnit"];
  durationSeconds:number|null;
  occurredAt?:Date;
}){
  const record:TutorUsageRecord={
    id:event.id??crypto.randomUUID(),ownerId:event.ownerId,source:event.source,
    provider:event.provider,model:event.model,status:event.status,
    inputTokens:event.inputTokens,outputTokens:event.outputTokens,
    otherTokens:event.otherTokens,totalTokens:event.totalTokens,
    cachedInputTokens:event.cachedInputTokens,billableUnits:event.billableUnits,
    billableUnit:event.billableUnit,durationSeconds:event.durationSeconds,
    occurredAt:event.occurredAt??new Date()
  };
  await recordTutorUsage(record);
}

export async function getTutorUsageTotals(ownerId:string,dayStart:Date,weekStart:Date){
  const collection=await tutorUsageCollection();
  const [row]=await collection.aggregate<{
    dailyInputTokens:number;weeklyInputTokens:number;
    dailyInputTokenReports:number;weeklyInputTokenReports:number;
    dailyOutputTokens:number;weeklyOutputTokens:number;
    dailyOutputTokenReports:number;weeklyOutputTokenReports:number;
    dailyOtherTokens:number;weeklyOtherTokens:number;
    dailyOtherTokenReports:number;weeklyOtherTokenReports:number;
    dailyTotalTokens:number;weeklyTotalTokens:number;
    dailyTotalTokenReports:number;weeklyTotalTokenReports:number;
    dailyCachedInputTokens:number;weeklyCachedInputTokens:number;
    dailyCachedInputTokenReports:number;weeklyCachedInputTokenReports:number;
    dailyReportedRequests:number;weeklyReportedRequests:number;
    dailyPartialRequests:number;weeklyPartialRequests:number;
    dailyUnreportedRequests:number;weeklyUnreportedRequests:number;
    dailyRequests:number;weeklyRequests:number;
    dailyImageRequests:number;weeklyImageRequests:number;
    dailyImageNeuronUnits:number;weeklyImageNeuronUnits:number;
    dailyImageNeuronReports:number;weeklyImageNeuronReports:number;
    dailyTranscriptionRequests:number;weeklyTranscriptionRequests:number;
    dailyTranscriptionSeconds:number;weeklyTranscriptionSeconds:number;
    dailyTranscriptionDurationReports:number;weeklyTranscriptionDurationReports:number;
  }>([
    {$match:{ownerId,occurredAt:{$gte:weekStart}}},
    {$group:{
      _id:null,
      dailyInputTokens:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$ifNull:["$inputTokens",0]},0]}},
      weeklyInputTokens:{$sum:{$ifNull:["$inputTokens",0]}},
      dailyInputTokenReports:{$sum:{$cond:[{$and:[{$gte:["$occurredAt",dayStart]},{$ne:[{$ifNull:["$inputTokens",null]},null]}]},1,0]}},
      weeklyInputTokenReports:{$sum:{$cond:[{$ne:[{$ifNull:["$inputTokens",null]},null]},1,0]}},
      dailyOutputTokens:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$ifNull:["$outputTokens",0]},0]}},
      weeklyOutputTokens:{$sum:{$ifNull:["$outputTokens",0]}},
      dailyOutputTokenReports:{$sum:{$cond:[{$and:[{$gte:["$occurredAt",dayStart]},{$ne:[{$ifNull:["$outputTokens",null]},null]}]},1,0]}},
      weeklyOutputTokenReports:{$sum:{$cond:[{$ne:[{$ifNull:["$outputTokens",null]},null]},1,0]}},
      dailyOtherTokens:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$ifNull:["$otherTokens",0]},0]}},
      weeklyOtherTokens:{$sum:{$ifNull:["$otherTokens",0]}},
      dailyOtherTokenReports:{$sum:{$cond:[{$and:[{$gte:["$occurredAt",dayStart]},{$ne:[{$ifNull:["$otherTokens",null]},null]}]},1,0]}},
      weeklyOtherTokenReports:{$sum:{$cond:[{$ne:[{$ifNull:["$otherTokens",null]},null]},1,0]}},
      dailyTotalTokens:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$ifNull:["$totalTokens",0]},0]}},
      weeklyTotalTokens:{$sum:{$ifNull:["$totalTokens",0]}},
      dailyTotalTokenReports:{$sum:{$cond:[{$and:[{$gte:["$occurredAt",dayStart]},{$ne:[{$ifNull:["$totalTokens",null]},null]}]},1,0]}},
      weeklyTotalTokenReports:{$sum:{$cond:[{$ne:[{$ifNull:["$totalTokens",null]},null]},1,0]}},
      dailyCachedInputTokens:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$ifNull:["$cachedInputTokens",0]},0]}},
      weeklyCachedInputTokens:{$sum:{$ifNull:["$cachedInputTokens",0]}},
      dailyCachedInputTokenReports:{$sum:{$cond:[{$and:[{$gte:["$occurredAt",dayStart]},{$ne:[{$ifNull:["$cachedInputTokens",null]},null]}]},1,0]}},
      weeklyCachedInputTokenReports:{$sum:{$cond:[{$ne:[{$ifNull:["$cachedInputTokens",null]},null]},1,0]}},
      dailyReportedRequests:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$and:[{$eq:["$status","reported"]},{$in:["$source",["chat","code","live","image"]]}]},1,0]},0]}},
      weeklyReportedRequests:{$sum:{$cond:[{$and:[{$eq:["$status","reported"]},{$in:["$source",["chat","code","live","image"]]}]},1,0]}},
      dailyPartialRequests:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$and:[{$eq:["$status","partial"]},{$in:["$source",["chat","code","live","image"]]}]},1,0]},0]}},
      weeklyPartialRequests:{$sum:{$cond:[{$and:[{$eq:["$status","partial"]},{$in:["$source",["chat","code","live","image"]]}]},1,0]}},
      dailyUnreportedRequests:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$and:[{$eq:["$status","unreported"]},{$in:["$source",["chat","code","live"]]}]},1,0]},0]}},
      weeklyUnreportedRequests:{$sum:{$cond:[{$and:[{$eq:["$status","unreported"]},{$in:["$source",["chat","code","live"]]}]},1,0]}},
      dailyRequests:{$sum:{$cond:[{$and:[{$gte:["$occurredAt",dayStart]},{$or:[{$in:["$source",["chat","code","live"]]},{$and:[{$eq:["$source","image"]},{$in:["$status",["reported","partial"]]}]}]}]},1,0]}},
      weeklyRequests:{$sum:{$cond:[{$or:[{$in:["$source",["chat","code","live"]]},{$and:[{$eq:["$source","image"]},{$in:["$status",["reported","partial"]]}]}]},1,0]}},
      dailyImageRequests:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$eq:["$source","image"]},1,0]},0]}},
      weeklyImageRequests:{$sum:{$cond:[{$eq:["$source","image"]},1,0]}},
      dailyImageNeuronUnits:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$eq:["$billableUnit","neurons"]},{$ifNull:["$billableUnits",0]},0]},0]}},
      weeklyImageNeuronUnits:{$sum:{$cond:[{$eq:["$billableUnit","neurons"]},{$ifNull:["$billableUnits",0]},0]}},
      dailyImageNeuronReports:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$and:[{$eq:["$source","image"]},{$eq:["$billableUnit","neurons"]}]},1,0]},0]}},
      weeklyImageNeuronReports:{$sum:{$cond:[{$and:[{$eq:["$source","image"]},{$eq:["$billableUnit","neurons"]}]},1,0]}},
      dailyTranscriptionRequests:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$eq:["$source","transcription"]},1,0]},0]}},
      weeklyTranscriptionRequests:{$sum:{$cond:[{$eq:["$source","transcription"]},1,0]}},
      dailyTranscriptionSeconds:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$and:[{$eq:["$source","transcription"]},{$ne:["$durationSeconds",null]}]},{$ifNull:["$durationSeconds",0]},0]},0]}},
      weeklyTranscriptionSeconds:{$sum:{$cond:[{$and:[{$eq:["$source","transcription"]},{$ne:["$durationSeconds",null]}]},{$ifNull:["$durationSeconds",0]},0]}},
      dailyTranscriptionDurationReports:{$sum:{$cond:[{$gte:["$occurredAt",dayStart]},{$cond:[{$and:[{$eq:["$source","transcription"]},{$ne:["$durationSeconds",null]}]},1,0]},0]}},
      weeklyTranscriptionDurationReports:{$sum:{$cond:[{$and:[{$eq:["$source","transcription"]},{$ne:["$durationSeconds",null]}]},1,0]}},
    }}
  ]).toArray();
  const empty=():TutorUsageTotals=>({inputTokens:0,outputTokens:0,otherTokens:0,totalTokens:0,cachedInputTokens:0,inputTokenReports:0,outputTokenReports:0,otherTokenReports:0,totalTokenReports:0,cachedInputTokenReports:0,reportedRequests:0,partialRequests:0,unreportedRequests:0,requests:0,imageRequests:0,imageNeuronUnits:0,imageNeuronReports:0,transcriptionRequests:0,transcriptionSeconds:0,transcriptionDurationReports:0});
  const daily=empty(),weekly=empty();
  if(row){
    daily.inputTokens=row.dailyInputTokens;weekly.inputTokens=row.weeklyInputTokens;
    daily.inputTokenReports=row.dailyInputTokenReports;weekly.inputTokenReports=row.weeklyInputTokenReports;
    daily.outputTokens=row.dailyOutputTokens;weekly.outputTokens=row.weeklyOutputTokens;
    daily.outputTokenReports=row.dailyOutputTokenReports;weekly.outputTokenReports=row.weeklyOutputTokenReports;
    daily.otherTokens=row.dailyOtherTokens;weekly.otherTokens=row.weeklyOtherTokens;
    daily.otherTokenReports=row.dailyOtherTokenReports;weekly.otherTokenReports=row.weeklyOtherTokenReports;
    daily.totalTokens=row.dailyTotalTokens;weekly.totalTokens=row.weeklyTotalTokens;
    daily.totalTokenReports=row.dailyTotalTokenReports;weekly.totalTokenReports=row.weeklyTotalTokenReports;
    daily.cachedInputTokens=row.dailyCachedInputTokens;weekly.cachedInputTokens=row.weeklyCachedInputTokens;
    daily.cachedInputTokenReports=row.dailyCachedInputTokenReports;weekly.cachedInputTokenReports=row.weeklyCachedInputTokenReports;
    daily.reportedRequests=row.dailyReportedRequests;weekly.reportedRequests=row.weeklyReportedRequests;
    daily.partialRequests=row.dailyPartialRequests;weekly.partialRequests=row.weeklyPartialRequests;
    daily.unreportedRequests=row.dailyUnreportedRequests;weekly.unreportedRequests=row.weeklyUnreportedRequests;
    daily.requests=row.dailyRequests;weekly.requests=row.weeklyRequests;
    daily.imageRequests=row.dailyImageRequests;weekly.imageRequests=row.weeklyImageRequests;
    daily.imageNeuronUnits=row.dailyImageNeuronUnits;weekly.imageNeuronUnits=row.weeklyImageNeuronUnits;
    daily.imageNeuronReports=row.dailyImageNeuronReports;weekly.imageNeuronReports=row.weeklyImageNeuronReports;
    daily.transcriptionRequests=row.dailyTranscriptionRequests;weekly.transcriptionRequests=row.weeklyTranscriptionRequests;
    daily.transcriptionSeconds=row.dailyTranscriptionSeconds;weekly.transcriptionSeconds=row.weeklyTranscriptionSeconds;
    daily.transcriptionDurationReports=row.dailyTranscriptionDurationReports;weekly.transcriptionDurationReports=row.weeklyTranscriptionDurationReports;
  }
  return {daily,weekly};
}

export type TutorUsageModelRoute={
  source:TutorUsageRecord["source"];
  provider:TutorUsageRecord["provider"];
  latestModel:string;
  latestAt:Date;
  models:string[];
  attempts:number;
};

/** Return only provider/model values actually recorded for this browser in the selected period. */
export async function getTutorUsageModelSummary(ownerId:string,weekStart:Date):Promise<TutorUsageModelRoute[]>{
  const collection=await tutorUsageCollection();
  const rows=await collection.aggregate<TutorUsageModelRoute>([
    {$match:{ownerId,occurredAt:{$gte:weekStart}}},
    {$sort:{occurredAt:-1}},
    {$group:{
      _id:{source:"$source",provider:"$provider"},
      source:{$first:"$source"},
      provider:{$first:"$provider"},
      latestModel:{$first:"$model"},
      latestAt:{$first:"$occurredAt"},
      models:{$addToSet:"$model"},
      attempts:{$sum:1}
    }},
    {$project:{_id:0,source:1,provider:1,latestModel:1,latestAt:1,models:1,attempts:1}},
    {$sort:{source:1,provider:1}}
  ]).toArray();
  return rows.map(row=>({...row,models:[...row.models].sort()}));
}
