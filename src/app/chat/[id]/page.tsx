import type {Metadata} from "next";
import TutorChat from "@/components/tutor-chat";

export const metadata:Metadata={title:"Tutor conversation"};

export default async function ConversationPage({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  return <TutorChat initialConversationId={id}/>;
}