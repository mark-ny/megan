import type {ImageMime} from './image-file';
export const SAVED_IMAGE_MAX_COUNT=20;
export const SAVED_IMAGE_MAX_TOTAL_BYTES=24_000_000;
export type SavedImage={id:string;model:string;description:string;mime:ImageMime;width:number;height:number;bytes:number;digest:string;createdAt:string};
export type ImageLibraryIndex={images:SavedImage[];limits:{count:number;totalBytes:number;imageBytes:number}};
