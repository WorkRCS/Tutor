import "server-only";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";

const COOKIE_NAME="tutor_browser_scope";
const COOKIE_MAX_AGE=60*60*24*365;

/**
 * Stable browser scope for separating task history when the app has no
 * sign-in/account system. The opaque identifier is server-issued and
 * HttpOnly; it is not a full authentication identity.
 */
export async function getTutorBrowserScope():Promise<string>{
 const store=await cookies();
 const existing=store.get(COOKIE_NAME)?.value;
 if(existing&&/^[a-f0-9-]{36}$/i.test(existing))return existing;
 const id=randomUUID();
 store.set(COOKIE_NAME,id,{
  httpOnly:true,
  secure:process.env.NODE_ENV==="production",
  sameSite:"lax",
  path:"/",
  maxAge:COOKIE_MAX_AGE
 });
 return id;
}
