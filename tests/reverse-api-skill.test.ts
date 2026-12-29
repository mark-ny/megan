import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {parseSkillPack} from '../src/lib/skills/format';
test('bundled reverse API skill imports exact real instructions with scope and license',()=>{
 const raw=readFileSync(new URL('../public/skills/reverse-api-engineer.json',import.meta.url),'utf8');
 const pack=parseSkillPack(raw,'reverse-api-engineer.json');
 assert.equal(pack.length,1);assert.equal(pack[0].slug,'reverse-api-engineer');
 assert.match(pack[0].instructions,/MIT License/);
 assert.match(pack[0].instructions,/dca472c9d3ac82ec568c71670dd68b83a2abfd19/);
 assert.match(pack[0].instructions,/Never collect browser sessions/);
 assert.match(pack[0].instructions,/Verify offline first/);
 assert.match(pack[0].instructions,/text-only environment/);
 assert.ok(pack[0].instructions.length>5000);
});
