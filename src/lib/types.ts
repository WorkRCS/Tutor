export type ChatRole="user"|"assistant";
export type ChatSource={title:string;url:string;domain:string;status:"found"|"reading"|"read"|"error";snippet?:string};
export type ChatAttachment={name:string;type:string;size:number;analysis?:string};
export type ChatMessage={id:string;role:ChatRole;content:string;createdAt:string;sources?:ChatSource[];attachments?:ChatAttachment[]};