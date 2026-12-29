import {conversationHandlers} from '@/lib/conversations/handlers';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(req:Request,ctx:Context){return conversationHandlers.read(req,(await ctx.params).id)}
export async function PUT(req:Request,ctx:Context){return conversationHandlers.save(req,(await ctx.params).id)}
export async function DELETE(req:Request,ctx:Context){return conversationHandlers.remove(req,(await ctx.params).id)}
