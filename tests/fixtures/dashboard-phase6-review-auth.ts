/** Local review identities only. Query flags select missing-feature test cases. */
export * from './dashboard-phase4-review-auth';
export const chatTestBrowserConfig=typeof location!=='undefined'&&new URLSearchParams(location.search).has('nochat')?null:Object.freeze({fixture:true});
