export const MANGA_CATALOG_KEY = "manga/v1/current.json";
export type MangaProvider = "mangalib" | "remanga" | "comick" | "mangadex";
export type MangaKind = "manga" | "manhwa" | "manhua" | "comic" | "unknown";
export type MangaManualMetadata = { title?:string; description?:string; genres?:string[]; publisher?:string; author?:string; artist?:string; year?:number; ageRating?:string; extraInfo?:string; };
export type MangaImportRecord = {
  manualMetadata?: MangaManualMetadata;
  manualAnimeIds?: string[];
  id:string; provider:MangaProvider; externalId:string; title:string; alternativeTitles:string[];
  description:string; coverUrl:string|null; year:number|null; kind:MangaKind; status:string|null;
  genres:string[]; authors:string[]; ageRating:string|null; language:"ru"; chapterCount:number;
  latestChapter:string|null; sourceUrl:string; importedAt:string; sourceUpdatedAt:string|null;
  sourceRating:number|null; sourceRatingCount:number|null; sourcePopularity:number|null;
  sourcePopularityType:"follows"|"views"|"rank"|"trending"|"unknown"|null;
  latestChapterAt:string|null; sourceAddedAt:string|null;
};
export function applyMangaManualMetadata(item: MangaImportRecord): MangaImportRecord & { publisher?:string; artist?:string; extraInfo?:string } {
 const m=item.manualMetadata??{}, authors=[m.author,m.artist].filter((v):v is string=>Boolean(v?.trim()));
 return {...item,title:m.title?.trim()||item.title,description:m.description?.trim()||item.description,genres:m.genres?.length?m.genres:item.genres,authors:m.author?.trim()?[m.author.trim()]:item.authors,year:m.year??item.year,ageRating:m.ageRating?.trim()||item.ageRating,publisher:m.publisher?.trim()||undefined,artist:m.artist?.trim()||undefined,extraInfo:m.extraInfo?.trim()||undefined};
}
export type MangaAnimeLinkCandidate = { id: string; title: string; englishTitle?: string; original?: string };

export function normalizeMangaAnimeLinkTitle(value: string): string {
 return value.normalize("NFKC").toLocaleLowerCase("ru-RU").normalize("NFKD")
  .replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ");
}

/** Manual links override automatic exact title/alias matching. */
export function findAnimeForManga(item: MangaImportRecord, anime: readonly MangaAnimeLinkCandidate[]): MangaAnimeLinkCandidate[] {
 const manualIds = Array.isArray(item.manualAnimeIds) ? [...new Set(item.manualAnimeIds)] : [];
 if (manualIds.length) {
  const selected = new Set(manualIds);
  return anime.filter(candidate => selected.has(candidate.id)).slice().sort((a,b)=>a.title.localeCompare(b.title,"ru"));
 }
 const keys = new Set([item.title,item.manualMetadata?.title,...item.alternativeTitles]
  .filter((value):value is string=>typeof value==="string"&&Boolean(value.trim()))
  .map(normalizeMangaAnimeLinkTitle).filter(Boolean));
 return anime.filter(candidate => [candidate.title,candidate.englishTitle,candidate.original]
  .filter((value):value is string=>typeof value==="string"&&Boolean(value.trim()))
  .some(value=>keys.has(normalizeMangaAnimeLinkTitle(value))))
  .slice().sort((a,b)=>a.title.localeCompare(b.title,"ru"));
}

/** Count distinct readable MangaLib chapters, not translation branches or stale catalogue counters. */
export function countMangaLibChapters(payload: unknown): number {
 const root = payload && typeof payload==="object"&&!Array.isArray(payload) ? payload as Record<string,unknown> : {};
 const data = root.data;
 let rows: unknown[] = Array.isArray(payload) ? payload : Array.isArray(data) ? data : [];
 if (!rows.length && data && typeof data==="object"&&!Array.isArray(data)) {
  const nested=data as Record<string,unknown>;
  for (const key of ["items","list","results","content"]) if (Array.isArray(nested[key])) { rows=nested[key] as unknown[]; break; }
 }
 if (!rows.length) for (const key of ["items","results","content","manga","chapters"]) if (Array.isArray(root[key])) { rows=root[key] as unknown[]; break; }
 const keys = new Set<string>();
 for (const value of rows) {
  if (!value || typeof value!=="object" || Array.isArray(value)) continue;
  const row=value as Record<string,unknown>;
  const number=String(row.number??row.chapter??row.chapter_number??"").trim();
  if (!/^[0-9]+(?:[.,][0-9]+)?$/.test(number)) continue;
  const volume=String(row.volume??row.volume_number??"").trim();
  const branches=Array.isArray(row.branches)?row.branches:[];
  const branch=branches[0]&&typeof branches[0]==="object"&&!Array.isArray(branches[0])?branches[0] as Record<string,unknown>:row;
  const branchId=String(branch.branch_id??branch.id??row.branch_id??"").trim();
  if (!/^\d{1,20}$/.test(branchId)) continue;
  keys.add(number.replace(",",".")+":"+(volume||""));
 }
 return keys.size;
}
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
 genres:[...new Map(x.genres.filter(v=>typeof v==="string").flatMap(v=>v.split(/[,;\n]+/)).map(v=>v.trim().slice(0,100)).filter(Boolean).map(v=>[v.toLocaleLowerCase("ru"),v] as const)).values()].slice(0,40),authors:x.authors.filter(v=>typeof v==="string").map(v=>v.slice(0,200)).slice(0,30),
 ageRating:typeof x.ageRating==="string"?x.ageRating.slice(0,50):null,language:"ru",chapterCount:x.chapterCount,
 latestChapter:typeof x.latestChapter==="string"?x.latestChapter.slice(0,100):null,sourceUrl:source.toString(),importedAt:x.importedAt,
 sourceUpdatedAt:typeof x.sourceUpdatedAt==="string"?x.sourceUpdatedAt.slice(0,80):null,
 sourceRating:finite(x.sourceRating,0,10),sourceRatingCount:finite(x.sourceRatingCount),sourcePopularity:finite(x.sourcePopularity),
 sourcePopularityType:popularityType,latestChapterAt:typeof x.latestChapterAt==="string"?x.latestChapterAt.slice(0,80):null,
 sourceAddedAt:typeof x.sourceAddedAt==="string"?x.sourceAddedAt.slice(0,80):null,
 manualAnimeIds: Array.isArray(x.manualAnimeIds) ? [...new Set(x.manualAnimeIds.filter((v):v is string=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v&&!/[\x00-\x1F\x7F]/.test(v)))].slice(0,50) : undefined,
 manualMetadata: x.manualMetadata && typeof x.manualMetadata==="object" ? (()=>{const m=x.manualMetadata as Record<string,unknown>;const clean=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";const genres=Array.isArray(m.genres)?[...new Map(m.genres.filter((v):v is string=>typeof v==="string").flatMap(v=>v.split(/[,;\n]+/)).map(v=>v.trim().slice(0,100)).filter(Boolean).map(v=>[v.toLocaleLowerCase("ru"),v] as const)).values()].slice(0,40):[];const year=finite(m.year,0,3000);return { ...(clean(m.title,300)?{title:clean(m.title,300)}:{}),...(clean(m.description,12000)?{description:clean(m.description,12000)}:{}),...(genres.length?{genres}:{}),...(clean(m.publisher,200)?{publisher:clean(m.publisher,200)}:{}),...(clean(m.author,200)?{author:clean(m.author,200)}:{}),...(clean(m.artist,200)?{artist:clean(m.artist,200)}:{}),...(year!==null?{year}:{}),...(clean(m.ageRating,50)?{ageRating:clean(m.ageRating,50)}:{}),...(clean(m.extraInfo,4000)?{extraInfo:clean(m.extraInfo,4000)}:{})};})() : undefined};
}
export function applyMangaCatalogMutation(state:MangaCatalogState,mutation:{type:"upsert";item:MangaImportRecord}|{type:"delete";id:string},now=new Date().toISOString()):MangaCatalogState{
 const items=state.items.slice();if(mutation.type==="upsert"){const i=items.findIndex(v=>v.id===mutation.item.id);if(i>=0)items[i]=mutation.item;else items.unshift(mutation.item);}
 else return {...state,revision:state.revision+1,updatedAt:now,items:items.filter(v=>v.id!==mutation.id)};
 return {...state,revision:state.revision+1,updatedAt:now,items};
}


export type MangaRelatedRecord = Pick<MangaImportRecord, "id" | "title" | "alternativeTitles" | "kind" | "genres" | "sourceRating" | "coverUrl" | "status">;

export function normalizeMangaRelatedTitle(value: string): string {
  return value.toLocaleLowerCase("ru-RU").normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[「」『』【】［］()[\]{}]/g, " ")
    .replace(/(?:^|[^\p{L}\p{N}])(?:тома|том|volume|vol\.?|часть|part|chapter|глава|сезон|season)\s*#?\s*\d+(?:[.,]\d+)?(?=$|[^\p{L}\p{N}])/giu, " ")
    .replace(/\s+(?:#\s*)?(?:2|3|4|5|ii|iii|iv|v)$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ").trim();
}

function mangaRelatedTitleKeys(item: Pick<MangaRelatedRecord, "title" | "alternativeTitles">): string[] {
  return [...new Set([item.title, ...item.alternativeTitles]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    .map(normalizeMangaRelatedTitle).filter(Boolean))];
}

function normalizeRelatedGenre(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ru-RU").trim().replace(/\s+/g, " ");
}

export function findRelatedManga(
  current: MangaRelatedRecord,
  catalogue: MangaRelatedRecord[],
  limit = 12,
): MangaRelatedRecord[] {
  if (!isMangaKind(current.kind) || !Number.isSafeInteger(limit) || limit <= 0) return [];
  const ownTitles = new Set(mangaRelatedTitleKeys(current));
  const ownGenres = new Set(current.genres.map(normalizeRelatedGenre).filter(Boolean));
  const sameKind = catalogue.filter(candidate =>
    candidate.id !== current.id && candidate.kind === current.kind
  );
  const exact: MangaRelatedRecord[] = [];
  const genreMatches: MangaRelatedRecord[] = [];
  for (const candidate of sameKind) {
    if (mangaRelatedTitleKeys(candidate).some(key => ownTitles.has(key))) {
      exact.push(candidate);
      continue;
    }
    if (ownGenres.size > 0 && candidate.genres.some(genre => ownGenres.has(normalizeRelatedGenre(genre)))) {
      genreMatches.push(candidate);
    }
  }
  const byRating = (a: MangaRelatedRecord, b: MangaRelatedRecord) =>
    (b.sourceRating ?? 0) - (a.sourceRating ?? 0);
  const overlap = (item: MangaRelatedRecord) =>
    new Set(item.genres.map(normalizeRelatedGenre).filter(genre => ownGenres.has(genre))).size;
  exact.sort(byRating);
  genreMatches.sort((a, b) => overlap(b) - overlap(a) || byRating(a, b));
  return [...exact, ...genreMatches].slice(0, limit);
}
