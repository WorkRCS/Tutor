import {spawn} from "node:child_process";
import {resolve} from "node:path";

const root=process.cwd();
const runnerUrl="http://127.0.0.1:43178/health";
const origin=process.env.TUTORX_ALLOWED_ORIGIN?.split(",")[0]?.trim()||"http://localhost:3000";
const children=[];
let shuttingDown=false;

async function runnerIsAlreadyRunning(){
  try{
    const response=await fetch(runnerUrl,{
      headers:{Origin:origin},
      signal:AbortSignal.timeout(700)
    });
    return response.ok;
  }catch{return false;}
}

function stopAll(code=0,signal="SIGTERM"){
  if(shuttingDown)return;
  shuttingDown=true;
  for(const child of children){
    if(child.exitCode===null&&!child.killed)child.kill(signal);
  }
  process.exitCode=code;
  setTimeout(()=>process.exit(code),1500).unref();
}

process.on("SIGINT",()=>stopAll(0,"SIGINT"));
process.on("SIGTERM",()=>stopAll(0,"SIGTERM"));

if(!await runnerIsAlreadyRunning()){
  const bridge=spawn(process.execPath,[resolve(root,"scripts/tutorx-bridge.mjs")],{
    cwd:root,env:process.env,stdio:"inherit"
  });
  children.push(bridge);
  bridge.on("error",error=>{
    console.error("[Tutor X local runner]",error);
    stopAll(1);
  });
  bridge.on("exit",(code,signal)=>{
    if(!shuttingDown){
      console.error("[Tutor X local runner] stopped unexpectedly",signal||code);
      stopAll(code??1);
    }
  });
}else{
  console.log("[Tutor X local runner] Reusing the runner on 127.0.0.1:43178.");
}

const nextCli=resolve(root,"node_modules/next/dist/bin/next");
const next=spawn(process.execPath,[nextCli,"dev",...process.argv.slice(2)],{
  cwd:root,env:process.env,stdio:"inherit"
});
children.push(next);
next.on("error",error=>{
  console.error("[Tutor development server]",error);
  stopAll(1);
});
next.on("exit",(code,signal)=>{
  if(!shuttingDown)stopAll(code??(signal?1:0));
});
