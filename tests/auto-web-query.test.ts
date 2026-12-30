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

test('public procurement discovery and deadline requests trigger automatically without explicit web wording',()=>{
 for(const p of ['Search for open website tenders in Zambia','Find open web design tenders in Zambia','What is the latest deadline for Habitat Zambia’s website redevelopment consultancy?','Please find current website development RFPs in Kenya','Could you look for freelance jobs in Canada?','Check today’s procurement deadlines']) assert.equal(wantsAutoSearch(p),true,p);
 assert.equal(publicQuery('Search for open website tenders in Zambia'),'open website tenders in Zambia');
 assert.equal(publicQuery('Find open web design tenders in Zambia'),'open web design tenders in Zambia');
 for(const p of ['Find the bug in this file','Find tenders in this spreadsheet','Find open tenders in my database','Do not search the web for open tenders','Don’t use web search for current news','Explain the history of tenders','Create a web search feature','Write a hypothetical tender proposal with current deadlines','List project tasks']) assert.equal(wantsAutoSearch(p),false,p);
 for(const p of ['Search for open website tenders for my client','Find open tenders in Zambia and email john@example.com','Search for tenders with API key abcdef']) assert.equal(publicQuery(p),undefined,p);
});


test('natural explicit search commands work without special category or a web toggle',()=>{
 for(const [prompt,query] of [
   ['search for me top liked cars','top liked cars'],
   ['Search for top liked cars','top liked cars'],
   ['Please search for me the most popular cars','the most popular cars'],
   ['Could you search for me trending motion graphics techniques?','trending motion graphics techniques'],
   ['Search best laptop processors','best laptop processors'],
   ['Search online for car reviews','car reviews']
 ]){assert.equal(wantsAutoSearch(prompt),true,prompt);assert.equal(publicQuery(prompt),query,prompt);}
 for(const prompt of ['Search for the bug in this file','Search for events in my database','Search for songs in my project','Do not search the web for top cars','Build a web search feature'])assert.equal(wantsAutoSearch(prompt),false,prompt);
 for(const prompt of ['Search for me my account details','Search for john@example.com','Search for me private customer data','Search for API key abcdef'])assert.equal(publicQuery(prompt),undefined,prompt);
});
