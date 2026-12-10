import TutorChat from "@/components/tutor-chat";

export default async function ConversationPage({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  return <TutorChat initialConversationId={id}/>;
}