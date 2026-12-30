/** Browser-only speech helpers. No backend, audio recording or network calls. */
export const MAX_TRANSCRIPT = 3000;
export const MAX_SPOKEN = 12000;
export const MAX_LISTEN_MS = 30000;

export type SpeechResult={isFinal:boolean;0?:{transcript?:string}};
export type VoiceChoice={voiceURI:string;name:string;lang:string;localService:boolean;default?:boolean};

/** Use the complete result list, not just resultIndex; interim results may be replaced. */
export function transcriptOf(results:ArrayLike<SpeechResult>,includeInterim=false):string {
  const phrases:string[]=[];
  for(let i=0;i<results.length;i++){
    const result=results[i];
    if(!result?.isFinal&&!includeInterim)continue;
    const word=result?.[0]?.transcript;
    if(typeof word==='string'&&word.trim())phrases.push(word.trim());
  }
  return phrases.join(' ').slice(0,MAX_TRANSCRIPT).trim();
}

export function preferredLocalVoice<T extends VoiceChoice>(voices:readonly T[],selectedURI:string,language:string):T|undefined {
  const local=voices.filter(v=>v.localService===true);
  const requested=language.toLowerCase();
  return local.find(v=>v.voiceURI===selectedURI)
    ??local.find(v=>v.lang.toLowerCase()===requested&&v.default)
    ??local.find(v=>v.lang.toLowerCase()===requested)
    ??local.find(v=>v.lang.toLowerCase().split('-')[0]===requested.split('-')[0])
    ??local.find(v=>v.default)
    ??local[0];
}

/** Verbalize normal text while avoiding code and long URL strings; bound each utterance. */
export function speechChunks(markdown:string):{chunks:string[];limited:boolean}{
  const clean=markdown
    .replace(/```[\s\S]*?(?:```|$)/g,' Code block omitted. ')
    .replace(/~~~[\s\S]*?(?:~~~|$)/g,' Code block omitted. ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g,' $1 ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
    .replace(/https?:\/\/[^\s<>()]+/gi,' link ')
    .replace(/^[ \t]{0,3}#{1,6}\s+/gm,'')
    .replace(/^[ \t]*[-*+]\s+/gm,'')
    .replace(/[*_`>]+/g,'')
    .replace(/\s+/g,' ').trim();
  const limited=clean.length>MAX_SPOKEN;
  let remaining=clean.slice(0,MAX_SPOKEN);
  // Keep surrogate pairs intact at truncation boundaries.
  if(/[\uD800-\uDBFF]$/.test(remaining))remaining=remaining.slice(0,-1);
  const chunks:string[]=[];
  while(remaining){
    if(remaining.length<=200){chunks.push(remaining);break;}
    const window=remaining.slice(0,200);
    const sentence=Math.max(window.lastIndexOf('. '),window.lastIndexOf('? '),window.lastIndexOf('! '),window.lastIndexOf('。'));
    let split=sentence>=60?sentence+1:window.lastIndexOf(' ');
    if(split<60)split=200;
    if(/[\uD800-\uDBFF]$/.test(remaining.slice(0,split)))split--;
    chunks.push(remaining.slice(0,split).trim());
    remaining=remaining.slice(split).trimStart();
  }
  return {chunks:chunks.filter(Boolean),limited};
}
