import {ImageResponse} from "next/og";

export const size={width:180,height:180};
export const contentType="image/png";

export default function AppleIcon(){
  return new ImageResponse(
    <div style={{
      width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",
      borderRadius:40,border:"1px solid rgba(255,255,255,.18)",background:"radial-gradient(circle at 26% 16%,#415b83 0%,#1a2a42 45%,#090d14 100%)",
      color:"#172337",fontSize:112,fontWeight:800,letterSpacing:"-10px"
    }}>
      <div style={{
        width:136,height:136,display:"flex",alignItems:"center",justifyContent:"center",
        borderRadius:36,border:"1px solid rgba(255,255,255,.72)",background:"linear-gradient(145deg,#ffffff 0%,#d8e3f2 48%,#9eb1ce 100%)",
        boxShadow:"0 12px 30px rgba(0,0,0,.25)"
      }}>T</div>
    </div>,
    {width:180,height:180}
  );
}