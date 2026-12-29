/** Explicit canonical origin fixes framework host normalization and rejects cross-site requests. */
export function sameOrigin(req:Request,required=false){
  const origin=req.headers.get('origin');if(!origin)return !required;
  if(req.headers.get('sec-fetch-site')==='cross-site')return false;
  try{
    const configured=process.env.MEGAN_PUBLIC_ORIGIN?.trim();
    return origin===(configured?new URL(configured).origin:new URL(req.url).origin);
  }catch{return false}
}
