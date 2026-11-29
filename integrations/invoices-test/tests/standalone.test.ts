import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
// The standalone preview is reference material, deliberately not a deployed
// module asset. Supply its path to repeat the original package check verbatim.
const path=process.env.INVOICE_TEST_REFERENCE_HTML || 'deliverables/kraken-facturas-preview.html';
test('offline artifact does not leak bundle strings into HTML or require external scripts',{skip:!existsSync(path)},()=>{
 const html=readFileSync(path,'utf8');
 assert.equal((html.match(/<\/script>/g)||[]).length,2);
 assert.equal(/<script[^>]+src=/.test(html),false);
 assert.equal((html.match(/<body>/g)||[]).length,1);
 assert.equal((html.match(/<\/body>/g)||[]).length,1);
 assert.match(html,/data:application\/pdf;base64,/);
});
