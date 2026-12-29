import {readPublicImageCatalog} from '@/lib/image-studio/provider';
import {authorizeImage,imageHeaders,imageError} from '@/lib/image-studio/http';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 try{await authorizeImage(req,false);return Response.json(await readPublicImageCatalog(req.signal),{headers:imageHeaders})}
 catch(e){return imageError(e)}
}
