import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicQuery,wantsAutoSearch,isPublicSearchQuery} from '../src/lib/web-search/auto-query';
test('auto-search triggers explicit or clearly fresh needs',()=>{
 for(const p of ['Search the web for current Next.js release','What is the latest version of Node.js?','What is the weather in Kisumu?','Today’s exchange rate for USD to KES','Look up official docs for CSS grid'])assert.equal(wantsAutoSearch(p),true,p);
 for(const p of ['Hello Megan','Write Python code to sort a list','Create a web search feature','Implement a search API','Write a fictional news story about today','Explain CSS grid'])assert.equal(wantsAutoSearch(p),false,p);
 assert.equal(publicQuery('Search the web for current Next.js release'),'current Next.js release');
});
test('private or complex context requires an independently supplied public query',()=>{
 for(const p of ['Search online for john@example.com','Look up my account','Search for password 123456','Search https://internal.example.com','Search this phone +254 700 111 222','Search web for tvly-fixture_test_key_123456789','Look up '+ 'X'.repeat(400),'Research this:\nprivate notes'])assert.equal(publicQuery(p),undefined,p);
 assert.equal(publicQuery('Search this private email john@example.com','Latest public Next.js release'),'Latest public Next.js release');
 assert.equal(publicQuery('Hello','my private customer details'),undefined);
 assert.equal(isPublicSearchQuery('foo\nbar'),false);
});
