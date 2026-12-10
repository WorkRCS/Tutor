import {ImageResponse} from "next/og";

export const runtime="edge";

export async function GET(){
  return new ImageResponse(
    <div style={{
      width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",
      background:"radial-gradient(circle at 28% 18%,#344b70 0%,#18263b 42%,#090d14 100%)",
      color:"#f7f9ff",fontSize:288,fontWeight:800,letterSpacing:"-28px"
    }}>
      <div style={{
        width:360,height:360,display:"flex",alignItems:"center",justifyContent:"center",
        borderRadius:92,background:"linear-gradient(145deg,#f7fbff,#a9bad4)",
        color:"#172337",boxShadow:"0 38px 90px rgba(0,0,0,.25)"
      }}>T</div>
    </div>,
    {width:512,height:512}
  );
}