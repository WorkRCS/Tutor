import type {Metadata} from "next";
import TutorEduWorkspace from "@/components/tutor-edu-workspace";

export const metadata:Metadata={title:"Tutor Edu — Personal AI Teacher",description:"Learn with a patient AI teacher, voice narration and an interactive blackboard."};

export default function TutorEduPage(){return <TutorEduWorkspace/>;}
