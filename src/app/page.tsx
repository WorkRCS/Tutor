import type {Metadata} from "next";
import TutorChat from "@/components/tutor-chat";

export const metadata:Metadata={title:"Tutor — AI workspace",description:"A focused workspace for learning, research and building."};

export default function Home(){return <TutorChat/>;}