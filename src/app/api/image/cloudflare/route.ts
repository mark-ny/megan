import {generateCloudflareImage} from '@/lib/image-studio/cloudflare';
import {authorizeImage,imageJson,imageHeaders,imageError} from '@/lib/image-studio/http';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function POST(req:Request){
 try{
  await authorizeImage(req,true);
  const result=await generateCloudflareImage(await imageJson(req),fetch,req.signal);
  return new Response(result.bytes,{headers:{...imageHeaders,'Content-Type':result.mime,'Content-Disposition':'inline'}});
 }catch(e){return imageError(e)}
}
