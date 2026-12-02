import {getApps,initializeApp} from 'firebase/app';
import {getAuth} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

/** Account pages use server APIs and only need Authentication, not the Firestore/Storage clients. */
export const app=getApps().find(candidate=>candidate.name==='[DEFAULT]')||initializeApp(firebaseConfig);
export const auth=getAuth(app);
