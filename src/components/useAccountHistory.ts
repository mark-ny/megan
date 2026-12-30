'use client';
import {useEffect,useMemo,useSyncExternalStore} from 'react';
import {AccountHistoryClient,type HistoryState} from '@/lib/accounts/history-client';
const empty:HistoryState={items:[],loading:false,pending:0,unsaved:[],error:''};
const noop=()=>()=>{};
const snapshot=()=>empty;
export function useAccountHistory(accountId?:string){
 const client=useMemo(()=>accountId?new AccountHistoryClient(accountId):null,[accountId]);
 const state=useSyncExternalStore(client?.subscribe??noop,client?.snapshot??snapshot,snapshot);
 useEffect(()=>{
  if(!client)return;client.open();
  // Refresh when returning to the browser to discover another device's chats.
  const refresh=()=>void client.refresh();
  const reconnect=()=>{client.retryUnsaved();refresh()};
  refresh();window.addEventListener('focus',refresh);window.addEventListener('online',reconnect);
  return()=>{window.removeEventListener('focus',refresh);window.removeEventListener('online',reconnect);client.close()}
 },[client]);
 return {client,state};
}
