export const MANGA_CATALOG_KEY = "manga/v1/current.json";
export type MangaProvider = "mangalib" | "remanga" | "comick" | "mangadex";
export type MangaKind = "manga" | "manhwa" | "manhua" | "comic" | "unknown";
export type MangaImportRecord = {
  id:string; provider:MangaProvider; externalId:string; title:string; alternativeTitles:string[];
  description:string; coverUrl:string|null; year:number|null; kind:MangaKind; status:string|null;
  genres:string[]; authors:string[]; ageRating:string|null; language:"ru"; chapterCount:number;
  latestChapter:string|null; sourceUrl:string; importedAt:string; sourceUpdatedAt:string|null;
  sourceRating:number|null; sourceRatingCount:number|null; sourcePopularity:number|null;
  sourcePopularityType:"follows"|"views"|"rank"|"trending"|"unknown"|null;
  latestChapterAt:string|null; sourceAddedAt:string|null;
};
export type MangaCatalogState={schemaVersion:1;revision:number;updatedAt:string;items:MangaImportRecord[]};
export type MangaSearchItem=Omit<MangaImportRecord,"importedAt">&{imported:boolean};
export function emptyMangaCatalogState():MangaCatalogState{return{schemaVersion:1,revision:0,updatedAt:new Date(0).toISOString(),items:[]};}
export function isMangaProvider(v:unknown):v is MangaProvider{return v==="mangalib"||v==="remanga"||v==="comick"||v==="mangadex";}
export function normalizeMangaCoverUrl(value:unknown,provider:MangaProvider):string|null{
 if(typeof value!=="string"||!value.trim()||value.length>2048)return null;
 const bases:Record<MangaProvider,string>={mangalib:"https://mangalib.me/",remanga:"https://remanga.org/",comick:"https://meo.comick.pictures/",mangadex:"https://uploads.mangadex.org/"};
 try{const u=new URL(value.trim(),bases[provider]);return u.protocol==="https:"?u.toString():null;}catch{return null;}
}
export function isMangaKind(v:unknown):v is MangaKind{return v==="manga"||v==="manhwa"||v==="manhua"||v==="comic"||v==="unknown";}
export function normalizeMangaStatus(value:unknown):string|null{
 if(value===null||value===undefined)return null;
 const raw=typeof value==="object"?(value as Record<string,unknown>).name??(value as Record<string,unknown>).label??(value as Record<string,unknown>).value:value;
 const s=String(raw??"").trim().toLowerCase();
 if(["completed","complete","finished","ended","завершено","завершена","завершён","завершённая"].includes(s))return "completed";
 if(["ongoing","publishing","releasing","выходит","выходит сейчас","онгоинг"].includes(s))return "ongoing";
 if(["hiatus","paused","on hold","пауза","приостановлена"].includes(s))return "hiatus";
 if(["cancelled","canceled","dropped","отменена"].includes(s))return "cancelled";
 return s.slice(0,100)||null;
}
function finite(value:unknown,min=0,max=1_000_000):number|null{const n=typeof value==="number"?value:Number(value);return Number.isFinite(n)&&n>=min&&n<=max?n:null;}
export function normalizeMangaImportRecord(value:unknown):MangaImportRecord|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const x=value as Partial<MangaImportRecord>;
 if(!isMangaProvider(x.provider)||typeof x.externalId!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(x.externalId)||x.id!==x.provider+":"+x.externalId||
 typeof x.title!=="string"||x.title.trim().length<2||x.title.length>300||typeof x.description!=="string"||x.description.length>12000||
 !isMangaKind(x.kind)||x.language!=="ru"||!Number.isSafeInteger(x.chapterCount)||!x.chapterCount||!Array.isArray(x.alternativeTitles)||
 !Array.isArray(x.genres)||!Array.isArray(x.authors)||typeof x.sourceUrl!=="string"||typeof x.importedAt!=="string")return null;
 const hosts:Record<MangaProvider,string[]>={mangalib:["mangalib.me","mangalib.org"],remanga:["remanga.org"],comick:["comick.dev","comick.io"],mangadex:["mangadex.org"]};
 let source:URL;try{source=new URL(x.sourceUrl);if(source.protocol!=="https:"||!hosts[x.provider].includes(source.hostname.toLowerCase()))return null;}catch{return null;}
 const cover:string|null=typeof x.coverUrl==="string"?x.coverUrl:null;if(cover){try{if(new URL(cover).protocol!=="https:")return null;}catch{return null;}}
 const popularityType=["follows","views","rank","trending","unknown"].includes(String(x.sourcePopularityType))?x.sourcePopularityType??null:null;
 return {id:x.id!,provider:x.provider,externalId:x.externalId,title:x.title.trim(),alternativeTitles:x.alternativeTitles.filter(v=>typeof v==="string").slice(0,30),
 description:x.description,coverUrl:cover,year:finite(x.year,0,3000),kind:x.kind,status:normalizeMangaStatus(x.status),
 genres:x.genres.filter(v=>typeof v==="string").map(v=>v.slice(0,100)).slice(0,40),authors:x.authors.filter(v=>typeof v==="string").map(v=>v.slice(0,200)).slice(0,30),
 ageRating:typeof x.ageRating==="string"?x.ageRating.slice(0,50):null,language:"ru",chapterCount:x.chapterCount,
 latestChapter:typeof x.latestChapter==="string"?x.latestChapter.slice(0,100):null,sourceUrl:source.toString(),importedAt:x.importedAt,
 sourceUpdatedAt:typeof x.sourceUpdatedAt==="string"?x.sourceUpdatedAt.slice(0,80):null,
 sourceRating:finite(x.sourceRating,0,10),sourceRatingCount:finite(x.sourceRatingCount),sourcePopularity:finite(x.sourcePopularity),
 sourcePopularityType:popularityType,latestChapterAt:typeof x.latestChapterAt==="string"?x.latestChapterAt.slice(0,80):null,
 sourceAddedAt:typeof x.sourceAddedAt==="string"?x.sourceAddedAt.slice(0,80):null};
}
export function applyMangaCatalogMutation(state:MangaCatalogState,mutation:{type:"upsert";item:MangaImportRecord}|{type:"delete";id:string},now=new Date().toISOString()):MangaCatalogState{
 const items=state.items.slice();if(mutation.type==="upsert"){const i=items.findIndex(v=>v.id===mutation.item.id);if(i>=0)items[i]=mutation.item;else items.unshift(mutation.item);}
 else return {...state,revision:state.revision+1,updatedAt:now,items:items.filter(v=>v.id!==mutation.id)};
 return {...state,revision:state.revision+1,updatedAt:now,items};
}
