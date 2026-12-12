"use client";

import dynamic from "next/dynamic";
import type {TutorEduExcalidrawBoardProps} from "./tutor-edu-excalidraw-canvas";

const TutorEduExcalidrawBoard=dynamic(
 ()=>import("./tutor-edu-excalidraw-canvas"),
 {
  ssr:false,
  loading:()=> <div className="tutor-edu-board tutor-edu-excalidraw-loading" role="status">Preparing the Excalidraw teaching board…</div>
 }
);

export default function TutorEduBoard(props:TutorEduExcalidrawBoardProps){
 return <TutorEduExcalidrawBoard {...props}/>;
}
