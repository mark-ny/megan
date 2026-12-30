import {scheduledTick} from '@/lib/automation/http';
import {runStore} from '@/lib/automation/store';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const POST=(req:Request)=>scheduledTick(req,runStore);
// Supports explicitly configured Vercel cron GET or authorized external scheduler.
export const GET=POST;
