import "katex/dist/katex.min.css";
import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = { title:"Tutor", description:"Ask anything. Explore ideas. Understand more.", applicationName:"Tutor", icons:{icon:"/icon.svg"}, appleWebApp:{capable:true,statusBarStyle:"black-translucent",title:"Tutor"} };
export const viewport: Viewport = { width:"device-width", initialScale:1, viewportFit:"cover", themeColor:[{media:"(prefers-color-scheme: dark)",color:"#0a0e14"},{media:"(prefers-color-scheme: light)",color:"#f4f7fc"}] };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en"><body>{children}</body></html>; }