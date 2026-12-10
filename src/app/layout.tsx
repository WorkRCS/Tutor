import "katex/dist/katex.min.css";
import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = { title:"Tutor", description:"Ask anything. Explore ideas. Understand more.", applicationName:"Tutor", icons:{icon:"/icon.svg"}, appleWebApp:{capable:true,statusBarStyle:"black-translucent",title:"Tutor"} };
export const viewport: Viewport = { width:"device-width", initialScale:1, viewportFit:"cover", themeColor:"#0b0d10" };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en"><body>{children}</body></html>; }