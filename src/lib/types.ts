export type ChatRole="user"|"assistant";
export type ChatSource={title:string;url:string;domain:string;status:"found"|"reading"|"read"|"error";snippet?:string};
export type ChatAttachment={name:string;type:string;size:number;analysis?:string};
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
  url:string;
  dataUrl?:string;
};
export type EduBoardAction =
  | {type:"text"|"formula";x:number;y:number;text:string;color?:string;size?:number}
  | {type:"line"|"arrow";x:number;y:number;x2:number;y2:number;color?:string;width?:number}
  | {type:"circle";x:number;y:number;r:number;color?:string;width?:number;fill?:boolean}
  | {type:"rect";x:number;y:number;width:number;height:number;color?:string;strokeWidth?:number;fill?:boolean}
  | {type:"path";points:Array<{x:number;y:number}>;color?:string;width?:number}
  | {type:"dot";x:number;y:number;label?:string;color?:string};
export type EduBoardTextElement={type:"text";x:number;y:number;text:string;fontSize?:number;color?:string};
export type EduBoardFormulaElement={type:"formula";x:number;y:number;latex:string;fontSize?:number;color?:string};
export type EduBoardShapeElement=
  | {type:"rectangle";x:number;y:number;width:number;height:number;label?:string;color?:string;fill?:boolean;fillColor?:string;strokeWidth?:number}
  | {type:"ellipse";x:number;y:number;width:number;height:number;label?:string;color?:string;fill?:boolean;fillColor?:string;strokeWidth?:number}
  | {type:"diamond";x:number;y:number;width:number;height:number;label?:string;color?:string;fill?:boolean;fillColor?:string;strokeWidth?:number};
export type EduBoardLineElement={type:"line";points:Array<{x:number;y:number}>;label?:string;color?:string;strokeWidth?:number};
export type EduBoardArrowElement={type:"arrow";points:Array<{x:number;y:number}>;label?:string;color?:string;strokeWidth?:number};
export type EduBoardTableElement={type:"table";x:number;y:number;width:number;height:number;columns:string[];rows:string[][]};
export type EduBoardChartElement={type:"chart";x:number;y:number;width:number;height:number;chartType:"bar"|"line"|"pie";title?:string;xAxisLabel?:string;yAxisLabel?:string;labels:string[];series:Array<{name:string;values:number[]}>};
export type EduBoardElement=EduBoardTextElement|EduBoardFormulaElement|EduBoardShapeElement|EduBoardLineElement|EduBoardArrowElement|EduBoardTableElement|EduBoardChartElement;
export type EduBoardStep={id:string;caption:string;narration:string;elements?:EduBoardElement[];actions?:EduBoardAction[]};
export type EduLessonData={
  boardActions?:EduBoardAction[];
  boardSteps?:EduBoardStep[];
  subject?:string;
  topic?:string;
};
export type ChatMessage={
  id:string;
  role:ChatRole;
  content:string;
  createdAt:string;
  sources?:ChatSource[];
  attachments?:ChatAttachment[];
  images?:GeneratedImage[];
  edu?:EduLessonData;
};
