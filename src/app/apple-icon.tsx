import {ImageResponse} from "next/og";

export const size={width:180,height:180};
export const contentType="image/png";

export default function AppleIcon(){
  return new ImageResponse(
    <div style={{
      width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",
      borderRadius:40,background:"radial-gradient(circle at 28% 18%,#344b70 0%,#18263b 42%,#090d14 100%)",
      color:"#172337",fontSize:112,fontWeight:800,letterSpacing:"-10px"
    }}>
      <div style={{
        width:136,height:136,display:"flex",alignItems:"center",justifyContent:"center",
        borderRadius:36,background:"linear-gradient(145deg,#f7fbff,#a9bad4)",
        boxShadow:"0 12px 30px rgba(0,0,0,.25)"
      }}>T</div>
    </div>,
    {width:180,height:180}
  );
}