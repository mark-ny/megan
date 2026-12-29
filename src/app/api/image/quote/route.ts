import {quoteImage,validateImageSpec} from '@/lib/image-studio/provider';
import {authorizeImage,imageJson,imageHeaders,imageError} from '@/lib/image-studio/http';
export const dynamic='force-dynamic';
export async function POST(req:Request){
 try{await authorizeImage(req,true);const spec=validateImageSpec(await imageJson(req));return Response.json(await quoteImage(spec,fetch,req.signal),{headers:imageHeaders})}
 catch(e){return imageError(e)}
}
