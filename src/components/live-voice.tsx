"use client";
import {useCallback,useRef,useState} from "react";
import {GoogleGenAI,Modality} from "@google/genai";
import {AudioLines,Mic,MicOff,Phone,PhoneOff,X} from "lucide-react";
type Props={onClose:()=>void};
type LiveSession=Awaited<ReturnType<InstanceType<typeof GoogleGenAI>["live"]["connect"]>>;
function downsample(input:Float32Array,sourceRate:number,targetRate:number){
  if(targetRate>=sourceRate)return input;
  const ratio=sourceRate/targetRate,length=Math.floor(input.length/ratio),output=new Float32Array(length);
  for(let i=0;i<length;i++){
    const start=Math.floor(i*ratio),end=Math.min(Math.floor((i+1)*ratio),input.length);
    let total=0;for(let j=start;j<end;j++)total+=input[j];
    output[i]=total/Math.max(1,end-start);
  }
  return output;
}
function encode(samples:Float32Array){
  const pcm=new Int16Array(samples.length);
  for(let i=0;i<samples.length;i++){const value=Math.max(-1,Math.min(1,samples[i]));pcm[i]=value<0?value*0x8000:value*0x7fff;}
  const bytes=new Uint8Array(pcm.buffer);
  let binary="";
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {data:btoa(binary),mimeType:"audio/pcm;rate=16000"};
}
export default function LiveVoice({onClose}:Props){
  const [connecting,setConnecting]=useState(false);
  const [connected,setConnected]=useState(false);
  const [muted,setMuted]=useState(false);
  const [transcript,setTranscript]=useState("");
  const [error,setError]=useState("");
  const sessionRef=useRef<LiveSession|null>(null);
  const mediaRef=useRef<MediaStream|null>(null);
  const contextRef=useRef<AudioContext|null>(null);
  const processorRef=useRef<ScriptProcessorNode|null>(null);
  const sourceRef=useRef<MediaStreamAudioSourceNode|null>(null);
  const playAtRef=useRef(0);
  const mutedRef=useRef(false);
  const playPcm=useCallback((data:string)=>{
    const context=contextRef.current;if(!context)return;
    const binary=atob(data),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    const pcm=new Int16Array(bytes.buffer),buffer=context.createBuffer(1,pcm.length,24000),channel=buffer.getChannelData(0);
    for(let i=0;i<pcm.length;i++)channel[i]=pcm[i]/32768;
    const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);
    const start=Math.max(context.currentTime+0.03,playAtRef.current);source.start(start);playAtRef.current=start+buffer.duration;
  },[]);
  const stop=useCallback(()=>{
    processorRef.current?.disconnect();sourceRef.current?.disconnect();
    mediaRef.current?.getTracks().forEach(track=>track.stop());
    void contextRef.current?.close();sessionRef.current?.close();
    processorRef.current=null;sourceRef.current=null;mediaRef.current=null;contextRef.current=null;sessionRef.current=null;
    setConnected(false);setConnecting(false);
  },[]);
  const connect=useCallback(async()=>{
    setConnecting(true);setError("");
    try{
      const response=await fetch("/api/live/token",{method:"POST"});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Could not start live conversation.");
      const ai=new GoogleGenAI({apiKey:data.token,httpOptions:{apiVersion:"v1beta"}});
      const session=await ai.live.connect({
        model:data.model,
        config:{responseModalities:[Modality.AUDIO],inputAudioTranscription:{},outputAudioTranscription:{}},
        callbacks:{
          onmessage:(message)=>{
            const server=message.serverContent;
            const incoming=server?.inputTranscription?.text;
            const outgoing=server?.outputTranscription?.text;
            if(incoming||outgoing)setTranscript(current=>(current+(incoming?"\nYou: "+incoming:"")+(outgoing?"\nTutor: "+outgoing:"")).slice(-1800));
            for(const part of server?.modelTurn?.parts??[]){
              if(part.inlineData?.data&&part.inlineData.mimeType?.startsWith("audio/pcm"))playPcm(part.inlineData.data);
            }
          },
          onerror:()=>setError("The live connection encountered an error."),
          onclose:()=>setConnected(false)
        }
      });
      sessionRef.current=session;
      const media=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      const context=new AudioContext();await context.resume();
      const source=context.createMediaStreamSource(media);
      const processor=context.createScriptProcessor(4096,1,1);
      const silent=context.createGain();silent.gain.value=0;
      processor.onaudioprocess=event=>{
        if(mutedRef.current||!sessionRef.current)return;
        const samples=downsample(event.inputBuffer.getChannelData(0),context.sampleRate,16000);
        sessionRef.current.sendRealtimeInput({audio:encode(samples)});
      };
      source.connect(processor);processor.connect(silent);silent.connect(context.destination);
      mediaRef.current=media;contextRef.current=context;sourceRef.current=source;processorRef.current=processor;
      setConnected(true);
    }catch(caught){
      setError(caught instanceof Error?caught.message:"Could not connect to live voice.");
      stop();
    }finally{setConnecting(false);}
  },[playPcm,stop]);
  const toggleMute=()=>{mutedRef.current=!mutedRef.current;setMuted(mutedRef.current);};
  return <div className="tutor-dialog-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
    <div className="tutor-dialog w-full max-w-md rounded-3xl p-6 sm:p-7">
      <div className="flex items-center justify-between">
        <div><p className="text-lg font-semibold">Tutor Live</p><p className="mt-1 text-xs text-neutral-400">Real-time voice conversation</p></div>
        <button onClick={()=>{stop();onClose();}} className="rounded-full p-2 text-neutral-400 hover:bg-white/10" aria-label="Close"><X size={18}/></button>
      </div>
      <div className="my-9 flex flex-col items-center">
        <div className={"flex h-32 w-32 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] "+(connected?"ring-4 ring-white/10":"")}>
          <AudioLines size={46} className={connected?"animate-pulse text-white":"text-neutral-500"}/>
        </div>
        <p className="mt-5 text-sm text-neutral-300">{connecting?"Connecting…":connected?"Listening — speak naturally":"Ready when you are"}</p>
      </div>
      {transcript&&<div className="mb-5 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl bg-black/30 p-3 text-xs leading-6 text-neutral-300">{transcript}</div>}
      {error&&<p className="mb-4 rounded-xl bg-red-500/10 p-3 text-xs text-red-300">{error}</p>}
      <div className="flex items-center justify-center gap-3">
        {!connected?<button disabled={connecting} onClick={connect} className="flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-medium text-black disabled:opacity-50"><Phone size={16}/>{connecting?"Connecting":"Start conversation"}</button>:<>
          <button onClick={toggleMute} className="rounded-full border border-white/10 p-3 hover:bg-white/10" aria-label={muted?"Unmute":"Mute"}>{muted?<MicOff size={18}/>:<Mic size={18}/>}</button>
          <button onClick={stop} className="rounded-full bg-red-500 p-3 text-white hover:bg-red-400" aria-label="End conversation"><PhoneOff size={18}/></button>
        </>}
      </div>
    </div>
  </div>;
}