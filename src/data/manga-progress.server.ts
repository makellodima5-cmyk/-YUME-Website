import { env as cloudflareEnv } from "cloudflare:workers";
import { readMangaCatalogState } from "@/data/manga-catalog.server";
import { hasTelegramAdminIdentity } from "@/data/admin-password.server";
import { isSameOriginRequest } from "@/lib/request-security";
import { enforceRateLimit } from "@/lib/rate-limit";

type Statement = { bind(...values: unknown[]): Statement; first<T=Record<string,unknown>>(): Promise<T|null>; run(): Promise<unknown> };
type Database = { prepare(sql:string): Statement };
type Environment = { YUME_DB?: Database; YUME_AUTH_SESSION_SECRET?: string; KODIK_RATE_LIMITER?: unknown };
type RuntimeGlobal = typeof globalThis & { __YUME_RUNTIME_ENV__?: unknown };
const COOKIE="__Host-yume-session";
function env():Environment { try{return cloudflareEnv as unknown as Environment;}catch{const v=(globalThis as RuntimeGlobal).__YUME_RUNTIME_ENV__;return v&&typeof v==="object"?v as Environment:{};} }
function json(value:unknown,status=200){return Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});}
function cookie(request:Request){for(const part of (request.headers.get("cookie")??"").split(";")){const index=part.indexOf("=");if(index>=0&&part.slice(0,index).trim()===COOKIE)return part.slice(index+1).trim();}return "";}
async function currentUserId(request:Request,db:Database):Promise<string|null>{
 const token=cookie(request),secret=env().YUME_AUTH_SESSION_SECRET??"";if(!token||secret.length<32)return null;
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const digest=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(token)));
 const hash=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
 const row=await db.prepare("SELECT s.user_id,s.expires_at FROM yume_sessions s JOIN yume_users u ON u.id=s.user_id WHERE s.token_hash=? AND u.provider='telegram'").bind(hash).first<{user_id:string;expires_at:number}>();
 return row&&row.expires_at>Date.now()?row.user_id:null;
}
const ID=/^(mangalib|remanga|comick|mangadex):[A-Za-z0-9_-]{1,100}$/;
export async function handleMangaProgress(request:Request):Promise<Response>{
 if(request.method!=="GET"&&request.method!=="POST")return json({error:"method_not_allowed"},405);
 if(request.method==="POST"){
  const limit=await enforceRateLimit(env().KODIK_RATE_LIMITER,request,"manga-progress");
  if(limit==="limited")return json({error:"rate_limited"},429);
  if(limit!=="allowed")return json({error:"rate_limiter_unavailable"},503);
  if(!isSameOriginRequest(request))return json({error:"cross_origin_request"},403);
 }
 if(!await hasTelegramAdminIdentity(request))return json({error:"admin_required"},403);
 const db=env().YUME_DB;if(!db)return json({error:"database_unavailable"},503);
 const userId=await currentUserId(request,db);if(!userId)return json({error:"authentication_required"},401);
 if(request.method==="GET"){
  const url=new URL(request.url),mangaId=url.searchParams.get("mangaId")??"";
  if(!ID.test(mangaId))return json({error:"invalid_manga_id"},400);
  const row=await db.prepare("SELECT manga_id,chapter_id,chapter_index,page_index,scroll_y,updated_at FROM yume_manga_reading_progress WHERE manga_id=? AND user_id=?").bind(mangaId,userId).first();
  return json({progress:row??null});
 }
 let body:unknown;try{const raw=await request.text();if(raw.length>2048)return json({error:"request_too_large"},413);body=JSON.parse(raw);}catch{return json({error:"invalid_json"},400);}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const value=body as Record<string,unknown>,mangaId=typeof value.mangaId==="string"?value.mangaId:"",chapterId=typeof value.chapterId==="string"?value.chapterId:"";
 const chapterIndex=value.chapterIndex,pageIndex=value.pageIndex,scrollY=value.scrollY;
 if(!ID.test(mangaId)||!chapterId||chapterId.length>120||!Number.isSafeInteger(chapterIndex)||Number(chapterIndex)<0||Number(chapterIndex)>100000||!Number.isSafeInteger(pageIndex)||Number(pageIndex)<0||Number(pageIndex)>10000||!Number.isSafeInteger(scrollY)||Number(scrollY)<0||Number(scrollY)>10000000)return json({error:"invalid_progress"},400);
 const state=await readMangaCatalogState();if(!state.items.some(item=>item.id===mangaId))return json({error:"manga_not_found"},404);
 await db.prepare("INSERT INTO yume_manga_reading_progress (manga_id,user_id,chapter_id,chapter_index,page_index,scroll_y,updated_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(manga_id,user_id) DO UPDATE SET chapter_id=excluded.chapter_id,chapter_index=excluded.chapter_index,page_index=excluded.page_index,scroll_y=excluded.scroll_y,updated_at=CURRENT_TIMESTAMP").bind(mangaId,userId,chapterId,Number(chapterIndex),Number(pageIndex),Number(scrollY)).run();
 return json({saved:true});
}
