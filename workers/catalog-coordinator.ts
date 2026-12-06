import { DurableObject } from "cloudflare:workers";
import { applyCatalogMutation, CATALOG_CURRENT_KEY, CATALOG_REVISION_PREFIX, emptyCatalogState, isCatalogRevisionPinned, isValidCatalogId, type CatalogMutation, type CatalogPointer, type CatalogState } from "@/data/catalog-r2.shared";
import { deleteCatalogSnapshotCacheRevision, pruneCatalogSnapshotCache, publishCatalogSnapshotCachePointer, readCatalogAdminCachePointer, readCatalogCachePointer, writeCatalogAdminSnapshotCache } from "@/data/catalog-kv-cache.shared";
import type { Anime } from "@/data/anime";
import { isHomeFeaturedEligible } from "@/data/home-featured.shared";
import { MANGA_CATALOG_KEY, emptyMangaCatalogState, normalizeMangaImportRecord, type MangaCatalogState } from "@/data/manga-catalog.shared";

type CoordinatorEnv = { CATALOG_BUCKET:R2Bucket; YUME_DB:D1Database; YUME_CATALOG_CACHE:KVNamespace };
type Env = { CATALOG_COORDINATOR:DurableObjectNamespace<CatalogCoordinator> };
type Operation = { id:string; mutation:CatalogMutation; acceptedAt:string; sequence:number; status:"pending"|"committed"; revision?:number };
type FeaturedSnapshot = { items:Anime[]; generatedAt:string; expiresAt:number; revision:number; retryAfter?:number };
const FEATURED_SNAPSHOT_KEY = "home:featured:v2";
const FEATURED_TTL_MS = 24 * 60 * 60 * 1000;
const FEATURED_RETRY_MS = 5 * 60 * 1000;

function validMutation(value:unknown):value is CatalogMutation {
  if(!value||typeof value!=="object")return false;
  const mutation=value as Record<string,unknown>;
  if(mutation.type==="upsert"||mutation.type==="replace")return Array.isArray(mutation.items)&&mutation.items.length<=100&&mutation.items.every(item=>Boolean(item)&&typeof item==="object"&&isValidCatalogId(item.id)&&typeof item.title==="string"&&item.title.length<=500);
  if(mutation.type==="delete"||mutation.type==="restore")return Array.isArray(mutation.animeIds)&&mutation.animeIds.length<=500&&mutation.animeIds.every(id=>isValidCatalogId(id))&&(!("titles" in mutation)||Boolean(mutation.titles)&&Object.entries(mutation.titles??{}).every(([id,title])=>isValidCatalogId(id)&&typeof title==="string"&&title.length<=500));
  if(mutation.type==="metadata")return !!mutation.values&&typeof mutation.values==="object"&&!Array.isArray(mutation.values)&&Object.entries(mutation.values).length<=100&&Object.entries(mutation.values).every(([key,value])=>/^[A-Za-z0-9:_-]{1,200}$/.test(key)&&typeof value==="string"&&value.length<=256000)&&(!mutation.deleteKeys||(Array.isArray(mutation.deleteKeys)&&mutation.deleteKeys.length<=100&&mutation.deleteKeys.every(key=>typeof key==="string"&&/^[A-Za-z0-9:_-]{1,200}$/.test(key))));
  if(mutation.type==="screenshots")return isValidCatalogId(mutation.animeId)&&Array.isArray(mutation.items)&&mutation.items.length<=100&&mutation.items.every(item=>{try{return Number.isSafeInteger(item.position)&&[item.originalUrl,item.previewUrl].every(value=>{const url=new URL(value);return (url.protocol==="https:"||url.protocol==="http:")&&value.length<=2048;});}catch{return false;}});
  if(mutation.type==="batch")return Array.isArray(mutation.mutations)&&mutation.mutations.length>0&&mutation.mutations.length<=100&&mutation.mutations.every(validMutation)&&!mutation.mutations.some(item=>item.type==="batch");
  return false;
}
async function sha256(value:string):Promise<string>{const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,"0")).join("");}

export class CatalogCoordinator extends DurableObject<CoordinatorEnv>{
  constructor(ctx:DurableObjectState,env:CoordinatorEnv){super(ctx,env);}

  async fetch(request:Request):Promise<Response>{
    const pathname = new URL(request.url).pathname;
    if (request.method === "GET" && pathname === "/internal/v1/manga-state") {
      const object = await this.env.CATALOG_BUCKET.get(MANGA_CATALOG_KEY);
      if (!object) return Response.json(emptyMangaCatalogState());
      try {
        const state = await object.json<MangaCatalogState>();
        if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.revision) || !Array.isArray(state.items)) {
          return Response.json({ error: "invalid_manga_catalog_state" }, { status: 503 });
        }
        return Response.json(state, { headers: { "Cache-Control": "private, no-store" } });
      } catch {
        return Response.json({ error: "invalid_manga_catalog_state" }, { status: 503 });
      }
    }
    if (request.method === "POST" && pathname === "/internal/v1/manga-mutate") {
      let input: { operationId?: unknown; mutation?: unknown };
      try { input = await request.json() as typeof input; } catch { return Response.json({ error: "invalid_json" }, { status: 400 }); }
      const operationId = typeof input.operationId === "string" ? input.operationId : "";
      const mutation = input.mutation as Record<string, unknown> | undefined;
      const isUpsert = mutation?.type === "upsert";
      const item = mutation && mutation.type === "upsert" ? normalizeMangaImportRecord(mutation.item) : null;
      const isDelete = mutation?.type === "delete" && typeof mutation.id === "string" &&
        /^(mangalib|remanga|comick|mangadex):[A-Za-z0-9_-]{1,100}$/.test(mutation.id);
      if (!/^[A-Za-z0-9_-]{12,80}$/.test(operationId) ||
          !(isUpsert && item && item.language === "ru" && item.chapterCount > 0) && !isDelete) {
        return Response.json({ error: "invalid_manga_mutation" }, { status: 400 });
      }
      return this.ctx.blockConcurrencyWhile(async () => {
        const operationKey = "manga-operation:" + operationId;
        const previous = await this.ctx.storage.get<{ fingerprint: string; revision: number }>(operationKey);
        const fingerprint = JSON.stringify(mutation);
        if (previous) {
          if (previous.fingerprint !== fingerprint) return Response.json({ error: "manga_operation_id_reused" }, { status: 409 });
          const current = await this.env.CATALOG_BUCKET.get(MANGA_CATALOG_KEY);
          const state = current ? await current.json<MangaCatalogState>() : emptyMangaCatalogState();
          return Response.json({ ok: true, duplicate: true, state });
        }
        const currentObject = await this.env.CATALOG_BUCKET.get(MANGA_CATALOG_KEY);
        let state: MangaCatalogState;
        try { state = currentObject ? await currentObject.json<MangaCatalogState>() : emptyMangaCatalogState(); }
        catch { return Response.json({ error: "invalid_manga_catalog_state" }, { status: 503 }); }
        if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.revision) || !Array.isArray(state.items)) {
          return Response.json({ error: "invalid_manga_catalog_state" }, { status: 503 });
        }
        const items = state.items.slice();
        if (isUpsert && item) {
          const index = items.findIndex(entry => entry.id === item.id);
          if (index >= 0) items[index] = item;
          else items.unshift(item);
        } else if (isDelete) {
          const index = items.findIndex(entry => entry.id === mutation!.id);
          if (index < 0) return Response.json({ error: "manga_source_not_found" }, { status: 404 });
          items.splice(index, 1);
        }
        const next: MangaCatalogState = { schemaVersion: 1, revision: state.revision + 1, updatedAt: new Date().toISOString(), items };
        const written = await this.env.CATALOG_BUCKET.put(MANGA_CATALOG_KEY, JSON.stringify(next), {
          httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
          onlyIf: currentObject ? { etagMatches: currentObject.etag } : { etagDoesNotMatch: "*" },
        });
        if (!written) return Response.json({ error: "manga_catalog_write_conflict" }, { status: 409 });
        await this.ctx.storage.put(operationKey, { fingerprint, revision: next.revision });
        return Response.json({ ok: true, state: next }, { headers: { "Cache-Control": "private, no-store" } });
      });
    }
    if(request.method==="POST"&&new URL(request.url).pathname==="/internal/v1/featured"){
      let input:{candidates?:unknown};
      try{input=await request.json() as typeof input;}catch{return Response.json({error:"invalid_json"},{status:400});}
      if(!Array.isArray(input.candidates)||input.candidates.length>100)return Response.json({error:"invalid_featured_candidates"},{status:400});
      const candidates:Anime[]=[];
      const seen=new Set<string>();
      for(const value of input.candidates){
        if(!value||typeof value!=="object")continue;
        const item=value as Partial<Anime>;
        if(typeof item.id!=="string"||!/^\d{1,12}$/.test(item.id)||seen.has(item.id)||
          typeof item.title!=="string"||!item.title.trim()||typeof item.posterUrl!=="string"||!item.posterUrl.trim()||
          typeof item.rating!=="number"||!Number.isFinite(item.rating)||item.rating<9||item.rating>10)continue;
        seen.add(item.id);
        candidates.push(item as Anime);
      }
      return this.ctx.blockConcurrencyWhile(async()=>Response.json(await this.getFeaturedSnapshot(candidates)));
    }
    if(request.method!=="POST")return Response.json({error:"method_not_allowed"},{status:405});
    let input:{operationId?:string;mutation?:unknown};
    try{input=await request.json() as typeof input;}catch{return Response.json({error:"invalid_json"},{status:400});}
    if(!input.operationId||!/^[A-Za-z0-9_-]{12,80}$/.test(input.operationId)||!validMutation(input.mutation))return Response.json({error:"invalid_catalog_mutation"},{status:400});
    return this.ctx.blockConcurrencyWhile(async()=>{
      const key="operation:"+input.operationId;
      const existing=await this.ctx.storage.get<Operation>(key);
      if(existing&&JSON.stringify(existing.mutation)!==JSON.stringify(input.mutation))return Response.json({error:"operation_id_reused"},{status:409});
      if(existing?.status==="committed")return Response.json({ok:true,revision:existing.revision,duplicate:true});
      // Arm recovery before persisting or executing a command; an empty alarm is harmless.
      await this.ctx.storage.setAlarm(Date.now()+60000);
      let operation:Operation;
      if(existing) operation=existing;
      else {
        operation=await this.ctx.storage.transaction(async(transaction)=>{
          const sequence=(await transaction.get<number>("catalog:next-sequence")??0)+1;
          const created:Operation={id:input.operationId!,mutation:input.mutation!,acceptedAt:new Date().toISOString(),sequence,status:"pending"};
          await transaction.put("catalog:next-sequence",sequence);
          await transaction.put(key,created);
          return created;
        });
      }
      try{
        const completed=await this.processPending();
        const result=completed.find(item=>item.id===operation.id);
        if(result?.status==="committed")return Response.json({ok:true,revision:result.revision,duplicate:Boolean(existing)});
        await this.ctx.storage.setAlarm(Date.now()+15000);
        return Response.json({error:"catalog_mutation_pending",operationId:operation.id},{status:503});
      }catch(error){
        console.error("[YUME][CATALOG_COORDINATOR] Mutation remains pending.",{operationId:operation.id,error});
        await this.ctx.storage.setAlarm(Date.now()+15000);
        return Response.json({error:"catalog_mutation_pending",operationId:operation.id},{status:503});
      }
    });
  }


  private async getFeaturedSnapshot(candidates:Anime[]):Promise<FeaturedSnapshot & {stale?:boolean}>{
    const now=Date.now();
    const previous=await this.ctx.storage.get<FeaturedSnapshot>(FEATURED_SNAPSHOT_KEY);
    if(previous&&previous.expiresAt>now)return previous;
    if(previous&&previous.retryAfter&&previous.retryAfter>now)return {...previous,stale:true};
    if(!candidates.length){
      if(previous){const fallback={...previous,retryAfter:now+FEATURED_RETRY_MS};await this.ctx.storage.put(FEATURED_SNAPSHOT_KEY,fallback);return {...fallback,stale:true};}
      return {items:[],generatedAt:new Date(now).toISOString(),expiresAt:now,revision:0,stale:true};
    }
    try{
      const pointerObject=await this.env.CATALOG_BUCKET.get(CATALOG_CURRENT_KEY);
      const pointer=pointerObject?await pointerObject.json<CatalogPointer>():null;
      if(!pointer||pointer.schemaVersion!==1||!Number.isSafeInteger(pointer.revision)||pointer.key!==CATALOG_REVISION_PREFIX+pointer.revision+".json")throw new Error("Published catalogue pointer is unavailable or invalid.");
      const publishedObject=await this.env.CATALOG_BUCKET.get(pointer.key);
      if(!publishedObject)throw new Error("Published catalogue revision is missing.");
      const publishedBody=await publishedObject.text();
      if(await sha256(publishedBody)!==pointer.checksum)throw new Error("Published catalogue checksum mismatch.");
      const published=JSON.parse(publishedBody) as CatalogState;
      if(published.schemaVersion!==1||published.revision!==pointer.revision||!Array.isArray(published.items))throw new Error("Published catalogue snapshot is invalid.");
      const publishedById=new Map(published.items.map(item=>[item.id,item]));
      const ranked=candidates.filter(item=>publishedById.has(item.id)).map(item=>publishedById.get(item.id)!).filter(item=>isHomeFeaturedEligible(item,new Date(now))).sort((a,b)=>(b.rating??-1)-(a.rating??-1)||a.id.localeCompare(b.id));
      if(!ranked.length)throw new Error("No rated poster-backed catalogue entries are available.");
      const uniqueSelection=ranked.slice(0,3);
      const snapshot:FeaturedSnapshot={items:uniqueSelection,generatedAt:new Date(now).toISOString(),expiresAt:now+FEATURED_TTL_MS,revision:pointer.revision};
      await this.ctx.storage.put(FEATURED_SNAPSHOT_KEY,snapshot);
      return snapshot;
    }catch(error){
      console.warn("[YUME][CATALOG_COORDINATOR] Daily featured refresh failed; preserving the last published set.",error);
      if(previous){const fallback={...previous,retryAfter:now+FEATURED_RETRY_MS};await this.ctx.storage.put(FEATURED_SNAPSHOT_KEY,fallback);return {...fallback,stale:true};}
      throw error;
    }
  }

  private async processPending():Promise<Operation[]>{
    const entries=await this.ctx.storage.list<Operation>({prefix:"operation:"});
    const pending=[...entries.entries()].filter(([,value])=>value.status==="pending").sort((a,b)=>a[1].sequence-b[1].sequence);
    const completed:Operation[]=[];
    for(const [key,operation] of pending){
      try{
        const revision=await this.commit(operation);
        const saved:Operation={...operation,status:"committed",revision};
        await this.ctx.storage.put(key,saved);
        await this.pruneOperationHistory(saved.sequence);
        completed.push(saved);
      }catch(error){
        console.warn("[YUME][CATALOG_COORDINATOR] Pending operation will be retried.",{operationId:operation.id,error});
        break;
      }
    }
    return completed;
  }

  private async commit(operation:Operation):Promise<number>{
    const pointerObject=await this.env.CATALOG_BUCKET.get(CATALOG_CURRENT_KEY);
    const pointer=pointerObject?await pointerObject.json<CatalogPointer>():null;
    if(pointer){
      if(pointer.schemaVersion!==1||pointer.key!==CATALOG_REVISION_PREFIX+pointer.revision+".json")throw new Error("Invalid current catalogue pointer.");
      if(pointer.operationId===operation.id){
        const existingObject=await this.env.CATALOG_BUCKET.get(pointer.key);
        if(existingObject){
          try{await this.publishCacheIfReady(await existingObject.json<CatalogState>());}
          catch(error){console.warn("[YUME][CATALOG_COORDINATOR] Shared cache refresh failed; Reader will use R2 fallback.",error);}
        }
        await this.appendJournal(operation,pointer.revision);
        await this.pruneOldRevision(pointer.revision);
        return pointer.revision;
      }
    }
    let state:CatalogState;
    if(pointer){
      const object=await this.env.CATALOG_BUCKET.get(pointer.key);
      if(!object)throw new Error("Current catalogue revision is missing.");
      const body=await object.text();
      if(await sha256(body)!==pointer.checksum)throw new Error("Current catalogue revision checksum mismatch.");
      state=JSON.parse(body) as CatalogState;
      if(state.schemaVersion!==1||state.revision!==pointer.revision||!Array.isArray(state.items))throw new Error("Current catalogue revision is invalid.");
    }else state=emptyCatalogState();

    const next=applyCatalogMutation(state,operation.mutation);
    next.revision=state.revision+1;
    const body=JSON.stringify(next);
    const checksum=await sha256(body);
    const key=CATALOG_REVISION_PREFIX+next.revision+".json";
    await this.env.CATALOG_BUCKET.put(key,body,{httpMetadata:{contentType:"application/json",cacheControl:"private, max-age=31536000, immutable"},customMetadata:{checksum,operationId:operation.id}});
    const nextPointer:CatalogPointer={schemaVersion:1,revision:next.revision,key,operationId:operation.id,checksum,updatedAt:next.updatedAt};
    const committed=await this.env.CATALOG_BUCKET.put(CATALOG_CURRENT_KEY,JSON.stringify(nextPointer),{
      httpMetadata:{contentType:"application/json",cacheControl:"no-store"},
      onlyIf:pointerObject?{etagMatches:pointerObject.etag}:{etagDoesNotMatch:"*"},
    });
    if(!committed)throw new Error("catalog_pointer_conflict");
    try{await this.publishCacheIfReady(next);}
    catch(error){console.warn("[YUME][CATALOG_COORDINATOR] Shared cache population failed; Reader will use R2 fallback.",error);}
    await this.appendJournal(operation,next.revision);
    await this.pruneOldRevision(next.revision);
    return next.revision;
  }

  private async publishCacheIfReady(state:CatalogState):Promise<void>{
    // Admin reads need the latest committed import checkpoint without forcing
    // the Reader to re-sign multiple R2 requests on every status poll. Keep it
    // separate from the public pointer so visitors never see a partial import.
    const previousPublic = await readCatalogCachePointer(this.env.YUME_CATALOG_CACHE);
    await writeCatalogAdminSnapshotCache(this.env.YUME_CATALOG_CACHE,state);
    if(state.metadata.admin_import_cache_pending==="1")return;
    await publishCatalogSnapshotCachePointer(this.env.YUME_CATALOG_CACHE,state);
    // A long import can pin the public revision far beyond the normal ten-revision
    // retention window. Once publication advances, release that old snapshot.
    if(previousPublic && previousPublic.revision !== state.revision && previousPublic.revision <= state.revision - 10) {
      await this.pruneRevisionIfUnpinned(previousPublic.revision);
    }
    await pruneCatalogSnapshotCache(this.env.YUME_CATALOG_CACHE,state.revision);
  }

  private async pruneOldRevision(revision:number):Promise<void>{
    await this.pruneRevisionIfUnpinned(revision - 10);
  }

  private async pruneRevisionIfUnpinned(revision:number):Promise<void>{
    if(revision<1)return;
    const [publicPointer,adminPointer]=await Promise.all([
      readCatalogCachePointer(this.env.YUME_CATALOG_CACHE),
      readCatalogAdminCachePointer(this.env.YUME_CATALOG_CACHE),
    ]);
    if(isCatalogRevisionPinned(revision,publicPointer?.revision,adminPointer?.revision))return;
    try{
      await this.env.CATALOG_BUCKET.delete(CATALOG_REVISION_PREFIX+revision+".json");
      await deleteCatalogSnapshotCacheRevision(this.env.YUME_CATALOG_CACHE,revision);
    }catch(error){
      console.warn("[YUME][CATALOG_COORDINATOR] Old revision cleanup failed.",{revision,error});
    }
  }

  private async pruneOperationHistory(sequence:number):Promise<void>{
    const cutoff=sequence-1000;
    if(cutoff<=0)return;
    const entries=await this.ctx.storage.list<Operation>({prefix:"operation:"});
    const obsolete=[...entries.entries()].filter(([,operation])=>operation.status==="committed"&&operation.sequence<cutoff).map(([key])=>key);
    if(obsolete.length)await this.ctx.storage.delete(obsolete);
  }

  private async appendJournal(operation:Operation,revision:number):Promise<void>{
    const mutationJson=JSON.stringify(operation.mutation);
    const digest=await sha256(mutationJson);
    const summary=(value:CatalogMutation):{types:string[];ids:string[];count:number;metadataKeys:string[]}=>{
      if(value.type==="batch"){
        const parts=value.mutations.map(summary);
        return {types:parts.flatMap(part=>part.types),ids:[...new Set(parts.flatMap(part=>part.ids))].slice(0,500),count:parts.reduce((sum,part)=>sum+part.count,0),metadataKeys:[...new Set(parts.flatMap(part=>part.metadataKeys))].slice(0,100)};
      }
      if(value.type==="upsert"||value.type==="replace")return {types:[value.type],ids:value.items.map(item=>item.id).slice(0,500),count:value.items.length,metadataKeys:[]};
      if(value.type==="delete"||value.type==="restore")return {types:[value.type],ids:value.animeIds.slice(0,500),count:value.animeIds.length,metadataKeys:[]};
      if(value.type==="screenshots")return {types:[value.type],ids:[value.animeId],count:value.items.length,metadataKeys:[]};
      return {types:[value.type],ids:[],count:0,metadataKeys:[...Object.keys(value.values),...(value.deleteKeys??[])].slice(0,100)};
    };
    const details=summary(operation.mutation);
    const payload=JSON.stringify({operationId:operation.id,mutationTypes:details.types,animeIds:details.ids,changedCount:details.count,metadataKeys:details.metadataKeys,payloadSha256:digest,payloadBytes:new TextEncoder().encode(mutationJson).byteLength,acceptedAt:operation.acceptedAt,revision});
    const result=await this.env.YUME_DB.prepare("INSERT INTO yume_catalog_write_journal (operation_id,event_type,payload,created_at) VALUES (?,?,?,CURRENT_TIMESTAMP)")
      .bind(operation.id,"committed:"+operation.mutation.type,payload).run();
    const rowsRead=Number(result.meta?.rows_read??0);
    const rowsWritten=Number(result.meta?.rows_written??0);
    console.info("[YUME][CATALOG_JOURNAL_METRICS]",{rowsRead,rowsWritten,payloadBytes:new TextEncoder().encode(payload).byteLength});
    if(rowsRead>0)console.warn("[YUME][CATALOG_JOURNAL_METRICS] D1 reported rows_read for an append-only catalogue journal INSERT.",{rowsRead});
  }

  async alarm():Promise<void>{
    await this.ctx.blockConcurrencyWhile(async()=>{
      try{
        const entries=await this.ctx.storage.list<Operation>({prefix:"operation:"});
        if(![...entries.values()].some(value=>value.status==="pending"))return;
        await this.processPending();
        const remaining=await this.ctx.storage.list<Operation>({prefix:"operation:"});
        if([...remaining.values()].some(value=>value.status==="pending"))await this.ctx.storage.setAlarm(Date.now()+60000);
      }catch(error){
        console.error("[YUME][CATALOG_COORDINATOR] Alarm retry failed.",error);
        await this.ctx.storage.setAlarm(Date.now()+60000);
      }
    });
  }
}

export default {
  async fetch(request:Request,env:Env):Promise<Response>{
    const pathname = new URL(request.url).pathname;
    if(request.method==="POST"&&pathname==="/internal/v1/featured")return env.CATALOG_COORDINATOR.getByName("yume-catalog").fetch(request);
    if(request.method==="POST"&&pathname==="/internal/v1/mutate")return env.CATALOG_COORDINATOR.getByName("yume-catalog").fetch(request);
    if(request.method==="GET"&&pathname==="/internal/v1/manga-state")return env.CATALOG_COORDINATOR.getByName("yume-catalog").fetch(request);
    if(request.method==="POST"&&pathname==="/internal/v1/manga-mutate")return env.CATALOG_COORDINATOR.getByName("yume-catalog").fetch(request);
    return new Response("Not Found",{status:404});
  },
} satisfies ExportedHandler<Env>;
