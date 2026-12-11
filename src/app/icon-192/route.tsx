import {ImageResponse} from "next/og";

export const runtime="edge";

export async function GET(){
  return new ImageResponse(
    <div style={{
      width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",
      background:"radial-gradient(circle at 26% 16%,#415b83 0%,#1a2a42 45%,#090d14 100%)",
      color:"#f7f9ff",fontSize:116,fontWeight:800,letterSpacing:"-12px"
    }}>
      <div style={{
        width:144,height:144,display:"flex",alignItems:"center",justifyContent:"center",
        borderRadius:38,border:"1px solid rgba(255,255,255,.72)",background:"linear-gradient(145deg,#ffffff 0%,#d8e3f2 48%,#9eb1ce 100%)",
        color:"#172337",boxShadow:"0 16px 36px rgba(0,0,0,.25)"
      }}>T</div>
    </div>,
    {width:192,height:192}
  );
}