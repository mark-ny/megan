import {videoEdit} from '@/lib/video-edit/routes';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=30;
export const POST=(req:Request)=>videoEdit.capabilities(req);
