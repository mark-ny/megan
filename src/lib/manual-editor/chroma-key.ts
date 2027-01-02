/** Original chroma matte for the bounded native V2 cache. Only a per-color
 * scalar distance enters the matte curve; pixel data stays in this browser. */
import type {CreativeBloodKernel} from './creative-blood';
import {easeMotionTS} from './motion-keyframes';
export type ChromaKey={color:string;tolerance:number;softness:number;spill:number};
export const DEFAULT_CHROMA_KEY:Readonly<ChromaKey>=Object.freeze({color:'#00ff00',tolerance:20,softness:15,spill:40});
type RGB=[number,number,number];
const rgb=(hex:string):RGB=>[parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)];
const MAX_TOLERANCE=60,MAX_SOFTNESS=40;
export function validateChromaKey(input:unknown):ChromaKey{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid chroma key settings.');
 const v=input as Record<string,unknown>,fields=Object.keys(DEFAULT_CHROMA_KEY);
 if(Object.keys(v).some(k=>!fields.includes(k))||fields.some(k=>!Object.hasOwn(v,k))||
    typeof v.color!=='string'||!/^#[0-9a-f]{6}$/i.test(v.color))throw Error('Choose a valid RGB screen color and chroma key settings.');
 const color=v.color.toLowerCase(),channels=rgb(color);
 if(Math.max(...channels)-Math.min(...channels)<32)throw Error('Choose a saturated screen color, not black, white or gray.');
 const percent=(key:string,max:number)=>{const value=v[key];if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0||value>max)throw Error('Chroma '+key+' must be an integer from 0 to '+max+'.');return value};
 return {color,tolerance:percent('tolerance',MAX_TOLERANCE),softness:percent('softness',MAX_SOFTNESS),spill:percent('spill',100)};
}
export function chromaSettingsKey(key:ChromaKey){const k=validateChromaKey(key);return [k.color,k.tolerance,k.softness,k.spill].join(':')}
export const CHROMA_MATTE_STEPS=255;
/** The 256-entry fixed curve is identical with and without Blood. Evaluate
 * real Blood only once per distance, never once per video pixel. */
export function chromaMatteTable(input:ChromaKey,kernel?:CreativeBloodKernel):Uint8Array{
 const key=validateChromaKey(input),lut=new Uint8Array(CHROMA_MATTE_STEPS+1);
 for(let i=0;i<lut.length;i++){
  const distance=i/CHROMA_MATTE_STEPS*100;
  const progress=distance<=key.tolerance?0:key.softness===0||distance>=key.tolerance+key.softness?1:(distance-key.tolerance)/key.softness;
  const expected=easeMotionTS(progress,'ease-in-out');
  const curved=kernel?kernel.ease(progress,'ease-in-out'):expected;
  if(curved!==expected)throw Error('Blood chroma matte parity failed.');
  lut[i]=Math.round(curved*255);
 }
 return lut;
}
export type ChromaProcessor={apply:(pixels:Uint8ClampedArray)=>void;engine:'blood'|'local-math'};
/** Normalize RGB by its brightest channel before comparing screen color.
 * This intentionally removes darker shades of the same hue (e.g. screen
 * shadows), not arbitrary subjects or backgrounds. Spill suppression
 * reduces only the unique dominant key channel, and only in the soft edge. */
export function createChromaProcessor(input:ChromaKey,kernel?:CreativeBloodKernel):ChromaProcessor{
 const key=validateChromaKey(input),c=rgb(key.color),max=Math.max(...c);
 const kr=c[0]/max,kg=c[1]/max,kb=c[2]/max;
 let dominant=-1;
 for(let i=0;i<3;i++)if(c[i]>c[(i+1)%3]&&c[i]>c[(i+2)%3])dominant=i;
 const lut=chromaMatteTable(key,kernel),spill=key.spill/100;
 return {engine:kernel?'blood':'local-math',apply(pixels){
  if(!(pixels instanceof Uint8ClampedArray)||pixels.length%4!==0)throw Error('Invalid local chroma pixels.');
  for(let i=0;i<pixels.length;i+=4){
   const a=pixels[i+3];if(a===0)continue;
   const r=pixels[i],g=pixels[i+1],b=pixels[i+2],peak=Math.max(r,g,b);
   if(peak===0)continue; // black has no chromaticity
   const distance=Math.max(Math.abs(r/peak-kr),Math.abs(g/peak-kg),Math.abs(b/peak-kb));
   const matte=lut[Math.round(distance*CHROMA_MATTE_STEPS)];
   if(matte===255)continue;
   const alpha=Math.round(a*matte/255);
   if(alpha===0){pixels[i]=pixels[i+1]=pixels[i+2]=pixels[i+3]=0;continue;}
   if(dominant>=0&&spill){
    const original=pixels[i+dominant],base=Math.max(pixels[i+(dominant+1)%3],pixels[i+(dominant+2)%3]);
    if(original>base)pixels[i+dominant]=Math.round(original-(original-base)*spill*(1-matte/255));
   }
   pixels[i+3]=alpha;
  }
 }};
}
