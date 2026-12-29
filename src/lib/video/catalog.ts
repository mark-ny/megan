/** Restricted, documented pricing families, only for original silent output.
 * Live metadata is mandatory: there are no static billable-model defaults.
 * https://openrouter.ai/docs/api_reference/videos
 */
export class VideoError extends Error {
  constructor(readonly status:number,message:string,readonly ambiguous=false){super(message);}
}
export type VideoModel = {id:string;name:string;durations:number[];resolutions:string[];ratios:string[];firstFrame:boolean;requiresFrame:boolean;audioToggle:boolean;microDollarsPerSecond:Record<string,number>};
export type VideoInput = {model:string;prompt:string;duration:number;resolution:string;aspectRatio:string;frame?:string};
const specs:Record<string,'veo'|'mischief'|'hailuo'|'runway'> = {
  'google/veo-3.1-lite':'veo','google/veo-3.1-fast':'veo','google/veo-3.1':'veo',
  'tbc/mischief-1':'mischief','minimax/hailuo-3-max':'hailuo','runway/gen-4.5':'runway',
};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function strings(v:unknown){return Array.isArray(v)&&v.every(x=>typeof x==='string')?v as string[]:[]}
function micros(raw:unknown,cents=false):number|null {
  if(typeof raw!=='string'||!/^\d{1,4}(?:\.\d{1,6})?$/.test(raw))return null;
  const [whole,fraction='']=raw.split('.');
  const result=(Number(whole)*1e6+Number(fraction.padEnd(6,'0')))/(cents?100:1);
  return Number.isSafeInteger(result)&&result>0?result:null;
}
export function normalizeCatalog(raw:unknown):VideoModel[] {
  if(!record(raw)||!Array.isArray(raw.data))throw new VideoError(502,'Provider model catalog is unavailable.');
  const output:VideoModel[]=[];
  for(const rawModel of raw.data) {
    if(!record(rawModel)||typeof rawModel.id!=='string'||!Object.hasOwn(specs,rawModel.id))continue;
    const m=rawModel, family=specs[m.id as string];
    if(!Array.isArray(m.output_modalities))continue;
    const video=m.output_modalities.find(o=>record(o)&&o.type==='video');
    if(!record(video)||!record(video.supported_parameters)||!record(m.pricing_skus))continue;
    const skus=m.pricing_skus, toggle=video.supported_parameters.generate_audio;
    if(family==='veo'?( !record(toggle)||toggle.type!=='boolean' ):m.generate_audio!==false)continue;
    // Reject an additional, unrecognized charge rather than underquote it.
    const recognized=(k:string)=>family==='veo'?/^duration_seconds_(with|without)_audio(?:_(720p|1080p|4k))?$/.test(k):
      family==='mischief'?/^cents_per_video_output_second_(480p|720p)$/.test(k):family==='hailuo'?/^duration_seconds(?:_(480p|768p))?$/.test(k):k==='cents_per_second_output';
    if(!Object.keys(skus).length||Object.keys(skus).some(k=>!recognized(k)||micros(skus[k],k.startsWith('cents_'))===null))continue;
    const durations=Array.isArray(m.supported_durations)?[...new Set(m.supported_durations.filter(v=>Number.isInteger(v)&&v>=2&&v<=10).sort((a,b)=>a-b))]:[];
    const ratios=strings(m.supported_aspect_ratios).filter(v=>['16:9','9:16','1:1','4:3','3:4','21:9'].includes(v));
    const resolutions=strings(m.supported_resolutions).filter(v=>['480p','720p','768p','1080p'].includes(v));
    const required=strings(m.required_input_modalities);
    if(!Array.isArray(m.required_input_modalities)||required.length!==m.required_input_modalities.length||required.some(v=>v!=='text'&&v!=='image'))continue;
    const firstFrame=strings(m.supported_frame_images).includes('first_frame'),requiresFrame=required.includes('image');
    if(requiresFrame&&!firstFrame)continue;
    const rates:Record<string,number>={};
    for(const r of resolutions) {
      let price:number|null=null;
      if(family==='veo')price=micros(skus['duration_seconds_without_audio_'+r]??skus.duration_seconds_without_audio);
      if(family==='mischief')price=micros(skus['cents_per_video_output_second_'+r],true);
      if(family==='hailuo')price=micros(skus['duration_seconds_'+r]??skus.duration_seconds);
      if(family==='runway')price=micros(skus.cents_per_second_output,true);
      if(price!==null)rates[r]=price;
    }
    if(!durations.length||!ratios.length||!Object.keys(rates).length)continue;
    output.push({id:m.id as string,name:typeof m.name==='string'?m.name.slice(0,90):m.id as string,durations,ratios,resolutions:Object.keys(rates),firstFrame,requiresFrame,audioToggle:family==='veo',microDollarsPerSecond:rates});
  }
  return output.sort((a,b)=>Math.min(...Object.values(a.microDollarsPerSecond))-Math.min(...Object.values(b.microDollarsPerSecond)));
}
export function validateFrame(raw:unknown):string|undefined {
  if(raw===undefined||raw==='')return undefined;
  if(typeof raw!=='string'||raw.length>2_100_000)throw new VideoError(400,'First-frame image must be a PNG, JPEG, or WebP under 1.5 MB.');
  const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);
  if(!m)throw new VideoError(400,'Upload a local image; network URLs are not accepted.');
  const b=Buffer.from(m[2],'base64');
  if(b.length===0||b.length>1_500_000||b.toString('base64')!==m[2])throw new VideoError(400,'First-frame image encoding or size is invalid.');
  const valid=m[1]==='png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
    m[1]==='jpeg'?b[0]===255&&b[1]===216&&b[2]===255:
    b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';
  if(!valid)throw new VideoError(400,'The file does not match its image format.');
  return raw;
}
export function validateInput(raw:unknown):VideoInput {
  if(!record(raw)||Object.keys(raw).some(k=>!['model','prompt','duration','resolution','aspectRatio','frame'].includes(k))||typeof raw.model!=='string'||!Object.hasOwn(specs,raw.model)||typeof raw.prompt!=='string'||!raw.prompt.trim()||raw.prompt.length>2000||!Number.isInteger(raw.duration)||typeof raw.resolution!=='string'||typeof raw.aspectRatio!=='string')throw new VideoError(400,'Enter a valid model, prompt and output settings.');
  const frame=validateFrame(raw.frame);
  return {model:raw.model,prompt:raw.prompt.trim(),duration:raw.duration as number,resolution:raw.resolution,aspectRatio:raw.aspectRatio,...(frame?{frame}:{})};
}
export function estimate(models:VideoModel[],input:VideoInput) {
  const m=models.find(m=>m.id===input.model);
  if(!m||!m.durations.includes(input.duration)||!m.resolutions.includes(input.resolution)||!m.ratios.includes(input.aspectRatio)||input.frame&&!m.firstFrame||!input.frame&&m.requiresFrame)throw new VideoError(400,'This model or setting has no verified price or capability. Refresh the model list.');
  const cost=m.microDollarsPerSecond[input.resolution]*input.duration;
  if(!Number.isSafeInteger(cost)||cost<=0||cost>5_000_000)throw new VideoError(400,'This clip exceeds the $5 studio estimate limit.');
  return {model:m,cost};
}
