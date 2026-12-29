export const IMAGE_RATIOS = ['1:1','16:9','9:16','4:3','3:4'] as const;
export type ImageRatio = typeof IMAGE_RATIOS[number];
export type ImageModel = {id:string;name:string;freeVariant:boolean;ratios:ImageRatio[]};
export type ImageCatalog = {checkedAt:string;models:ImageModel[];freeCount:number};
export type ImageSpec = {modelId:string;prompt:string;ratio:ImageRatio;freeOnly:boolean};
export type ImageQuote = {quoteId:string;modelId:string;providerTag:string;providerName:string;ratio:ImageRatio;resolution?:string;format?:'png'|'jpeg'|'webp';estimatedUsd:number;checkedAt:string;free:boolean};
export const IMAGE_PROMPT_MAX=2000;
export const IMAGE_BYTES_MAX=4_000_000;
