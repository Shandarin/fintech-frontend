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

export function readLayout(key:string){
  const raw=localStorage.getItem(key);
  if(raw===null) return;
  const ids:unknown=JSON.parse(raw);
  if(!Array.isArray(ids)) return;
  const allowed=sanitizeDashboardWidgets(ids);
  if(allowed.length===ids.length && allowed.every((id,i)=>id===ids[i])) return allowed;
}
export function saveLayout(key:string,ids:readonly string[]){
  const allowed=sanitizeDashboardWidgets(ids);
  localStorage.setItem(key,JSON.stringify(allowed));
  return allowed;
}
