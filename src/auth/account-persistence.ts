import type {Auth,Persistence} from 'firebase/auth';
/** Keep the existing Firebase session; never fall back to token localStorage. */
export async function configureAccountPersistence(auth:Auth,sdk:{setPersistence:(auth:Auth,persistence:Persistence)=>Promise<void>;indexedDBLocalPersistence:Persistence;browserSessionPersistence:Persistence}){
  try{await sdk.setPersistence(auth,sdk.indexedDBLocalPersistence);}
  catch{await sdk.setPersistence(auth,sdk.browserSessionPersistence);}
}
