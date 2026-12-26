import { board, type Board, type Cell } from './grid';
import { sanitizeDashboardWidgets } from './widgets';

// Preference slots only. A local namespace avoids saving the account name. It is not an authorization boundary.
export async function layoutKey(username:string|undefined,slot:number) {
  if(![1,2,3].includes(slot)) throw new Error('未知布局');
  let owner='visitor';
  if(username){
    const id=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('layout:'+username));
    owner=Array.from(new Uint8Array(id),n=>n.toString(16).padStart(2,'0')).join('');
  }
  return 'fintech.layout.v1.'+owner+'.'+slot;
}

export function readBoard(key:string){
  const raw=localStorage.getItem(key);
  if(raw===null) return;
  const data=JSON.parse(raw);
  const ids:unknown=Array.isArray(data)?data:data?.ids;
  if(!Array.isArray(ids)) return;
  const allowed=sanitizeDashboardWidgets(ids);
  if(allowed.length===ids.length && allowed.every((id,i)=>id===ids[i])) return board(allowed,data.cells,data.dock);
}
export function readLayout(key:string){return readBoard(key)?.ids;}
export function saveLayout(key:string,ids:readonly string[],cells?:Cell[],dock?:Board["dock"]){
  const allowed=sanitizeDashboardWidgets(ids);
  localStorage.setItem(key,JSON.stringify(cells?board(allowed,cells,dock):allowed));
  return allowed;
}
