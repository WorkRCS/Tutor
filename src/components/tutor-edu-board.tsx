"use client";

import dynamic from "next/dynamic";
import type {TutorEduNotebookBoardProps} from "./tutor-edu-excalidraw-canvas";

const TutorEduNotebookBoard=dynamic(
 ()=>import("./tutor-edu-excalidraw-canvas"),
 {
  ssr:false,
  loading:()=> <div className="tutor-edu-board tutor-edu-notebook-loading" role="status">Preparing your lesson notebook…</div>
 }
);

export default function TutorEduBoard(props:TutorEduExcalidrawBoardProps){
 return <TutorEduExcalidrawBoard {...props}/>;
}
