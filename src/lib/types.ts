export type ChatRole="user"|"assistant";
export type ChatSource={title:string;url:string;domain:string;status:"found"|"reading"|"read"|"error";snippet?:string};
export type ChatAttachment={name:string;type:string;size:number;analysis?:string};
export type GeneratedImage={id:string;prompt:string;model:string;mimeType:string;width:number;height:number;createdAt:string;url:string};
export type ChatMessage={id:string;role:ChatRole;content:string;createdAt:string;sources?:ChatSource[];attachments?:ChatAttachment[];images?:GeneratedImage[]};
export type GeneratedImage={
  id:string;
  prompt:string;
  model:string;
  width:number;
  height:number;
  aspectRatio:string;
  mimeType:string;
  filename:string;
  createdAt:string;
  dataUrl?:string;
};
