import {videoAction} from '@/lib/video/routes';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const POST=(req:Request)=>videoAction(req,'download');
