import type {ClipVisual} from './timeline';
import type {CreativeBloodKernel} from './creative-blood';

export type CreativeLookValues=Pick<ClipVisual,'brightness'|'contrast'|'saturation'>;
type Look={label:string;description:string;values:Readonly<CreativeLookValues>};
/** Original, bounded looks using already-supported Canvas adjustments.
 * These are not imported LUTs, film stock emulations or proprietary effects. */
export const CREATIVE_LOOKS={
 neutral:{label:'Neutral',description:'Clear color adjustments only.',values:{brightness:1,contrast:1,saturation:1}},
 'muted-cinema':{label:'Muted cinema',description:'Deeper contrast with restrained color.',values:{brightness:.95,contrast:1.2,saturation:.65}},
 vivid:{label:'Vivid',description:'Bright, high-color details.',values:{brightness:1.05,contrast:1.15,saturation:1.55}},
 'mono-detail':{label:'Mono detail',description:'Black and white with stronger detail.',values:{brightness:1.05,contrast:1.2,saturation:0}},
 'soft-light':{label:'Soft light',description:'Lighter, gentler contrast.',values:{brightness:1.15,contrast:.85,saturation:.85}},
 'low-key':{label:'Low key',description:'Darker, contrast-forward color.',values:{brightness:.75,contrast:1.3,saturation:.85}},
} as const satisfies Record<string,Look>;
export type CreativeLook=keyof typeof CREATIVE_LOOKS;
export const CREATIVE_LOOK_IDS=Object.keys(CREATIVE_LOOKS) as CreativeLook[];
/** Exact integer equivalent of the approved cubic Blood easing. Used only by
 * an explicitly labeled local fallback; stored results are ordinary numeric
 * adjustments and do not depend on WASM at playback/export time. */
function fallbackEase(intensity:number){
 const p=BigInt(intensity)*10000n,q=1000000n-p;
 const cube=(x:bigint)=>Number((4n*x*x*x+500000000000n)/1000000000000n);
 return (p<500000n?cube(p):1000000-cube(q))/1000000;
}
export function planCreativeLook(look:CreativeLook,intensity:number,kernel?:CreativeBloodKernel):{values:CreativeLookValues;engine:'blood'|'local-math'}{
 if(typeof look!=='string'||!Object.prototype.hasOwnProperty.call(CREATIVE_LOOKS,look))throw Error('Unknown original color look.');
 if(!Number.isSafeInteger(intensity)||intensity<0||intensity>100)throw Error('Color look intensity must be 0–100.');
 const progress=kernel?kernel.ease(intensity/100,'ease-in-out'):fallbackEase(intensity);
 if(!Number.isFinite(progress)||progress<0||progress>1)throw Error('Invalid creative look intensity result.');
 const target=CREATIVE_LOOKS[look].values;
 // Snap to the existing 0.05 inspector step; this avoids slider/value drift.
 const blend=(value:number)=>Math.round((1+(value-1)*progress)*20)/20;
 return {values:{brightness:blend(target.brightness),contrast:blend(target.contrast),saturation:blend(target.saturation)},engine:kernel?'blood':'local-math'};
}
