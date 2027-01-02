import type {SavedAssetMetadata} from '../openverse/saved-assets';

/** Display-only provenance retained with the project media (never fetched). */
export type AssetAttribution={
 title:string;creator:string;source:string;license:SavedAssetMetadata['license'];licenseVersion:string;credit:string;previewOnly:boolean;
 sourceUrl?:string;licenseUrl?:string;openverseUrl?:string;
};
const text=(v:unknown,max:number,empty=false)=>{
 if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v)||(!empty&&!v.trim()))throw Error('Invalid asset credit.');return v;
};
function safeUrl(v:unknown){
 if(typeof v!=='string'||v.length>1500||/[\x00-\x20\x7f]/.test(v))throw Error('Invalid asset source link.');
 const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||u.href!==v)throw Error('Invalid asset source link.');
 return v;
}
export function validateAssetAttribution(v:unknown,kind:'image'|'audio'|'video'):AssetAttribution{
 if(!v||typeof v!=='object'||Array.isArray(v)||kind==='video')throw Error('Invalid asset source metadata.');
 const r=v as Record<string,unknown>,keys=['title','creator','source','license','licenseVersion','credit','previewOnly','sourceUrl','licenseUrl','openverseUrl'];
 if(Object.keys(r).some(k=>!keys.includes(k))||typeof r.previewOnly!=='boolean')throw Error('Invalid asset source metadata.');
 const title=text(r.title,180),creator=text(r.creator,120),source=text(r.source,60),credit=text(r.credit,2048),licenseVersion=text(r.licenseVersion,10,true),previewOnly=r.previewOnly;
 if(r.license==='user-provided'){
  if(source!=='Local import'||licenseVersion!==''||previewOnly||r.sourceUrl!==undefined||r.licenseUrl!==undefined||r.openverseUrl!==undefined)throw Error('Invalid local asset credit.');
  return {title,creator,source,credit,license:'user-provided',licenseVersion,previewOnly};
 }
 const license=r.license;
 const expected=license==='cc0'&&licenseVersion==='1.0'?'https://creativecommons.org/publicdomain/zero/1.0/':license==='pdm'&&licenseVersion==='1.0'?'https://creativecommons.org/publicdomain/mark/1.0/':license==='by'&&['1.0','2.0','2.5','3.0','4.0'].includes(licenseVersion)?'https://creativecommons.org/licenses/by/'+licenseVersion+'/':undefined;
 if((license!=='cc0'&&license!=='pdm'&&license!=='by')||!expected||r.licenseUrl!==expected||previewOnly!==(kind==='audio'))throw Error('Invalid asset license.');
 const sourceUrl=safeUrl(r.sourceUrl),openverseUrl=safeUrl(r.openverseUrl);
 const sourceHost=new URL(sourceUrl).hostname;
 if(!new RegExp('^https://openverse\\.org/'+kind+'/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$','i').test(openverseUrl))throw Error('Invalid Openverse asset link.');
 if(kind==='audio'&&(source!=='freesound'||!['freesound.org','www.freesound.org'].includes(sourceHost)||!/^\/people\/[^/]+\/sounds\/\d+\/?$/.test(new URL(sourceUrl).pathname)))throw Error('Invalid sound-effect source.');
 if(kind==='image'&&!((source==='flickr'&&['flickr.com','www.flickr.com'].includes(sourceHost))||(source==='wikimedia'&&sourceHost==='commons.wikimedia.org')))throw Error('Invalid image source.');
 return {title,creator,source,credit,license,licenseVersion,previewOnly,sourceUrl,licenseUrl:expected,openverseUrl};
}
export function attributionFromSavedAsset(asset:SavedAssetMetadata):AssetAttribution{
 const {title,creator,source,license,licenseVersion,credit,previewOnly,sourceUrl,licenseUrl,openverseUrl}=asset;
 return validateAssetAttribution({title,creator,source,license,licenseVersion,credit,previewOnly,...(sourceUrl?{sourceUrl}:{}),...(licenseUrl?{licenseUrl}:{}),...(openverseUrl?{openverseUrl}:{})},asset.kind);
}

export type PendingEditorAsset={requestId:string;scope:string|null;file:File;asset:SavedAssetMetadata};
