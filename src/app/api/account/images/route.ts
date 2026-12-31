import {currentAccount} from '@/lib/accounts/auth';
import {createImageLibraryHandlers,generatedImageStore} from '@/lib/image-studio/saved-images';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const handlers=createImageLibraryHandlers({store:generatedImageStore,currentAccount});
export const GET=handlers.get;
export const POST=handlers.save;
export const DELETE=handlers.remove;
