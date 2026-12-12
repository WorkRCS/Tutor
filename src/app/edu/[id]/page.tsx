import type {Metadata} from "next";
import TutorEduWorkspace from "@/components/tutor-edu-workspace";

export const metadata:Metadata={title:"Tutor Edu Lesson"};

export default async function TutorEduLessonPage({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  return <TutorEduWorkspace initialConversationId={id}/>;
}
