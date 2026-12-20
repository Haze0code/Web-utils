import test from 'node:test';
import assert from 'node:assert/strict';
import { combineNote } from '../extension/src/modules/notes/lib/merge.js';
import { parseBackup, buildBackup, mergeBackup, preview } from '../extension/src/modules/settings/lib/backup.js';
import { restoreData } from '../extension/src/background/restore.js';
import { cleanupRules } from '../extension/src/modules/url-cleaner/automatic.js';
import { cleanText } from '../extension/src/modules/url-cleaner/rules.js';
import { createCleanupHistory } from '../extension/src/modules/url-cleaner/history.js';
import { inspectWithYtDlp } from '../extension/src/modules/videos/native.js';
import { advice, explain, outcome } from '../extension/src/modules/videos/status.js';
import { mergeRows, filterRows } from '../extension/src/modules/downloads/model.js';
import { searchModules } from '../extension/src/panel/groups.js';
import { switchProfile } from '../extension/src/panel/profiles.js';

const note = text => ({ text, links: [] });
const backup = (data, version = 1) => parseBackup(JSON.stringify({ app: 'web-utils', version, data })).data;

test('Two writers preserve independent edits and both conflicting texts', () => {
  const a = { ...note('first'), links: [{url:'https://example.org',at:5}] };
  const b = combineNote(a, note('second'), note('before'));
  assert.equal(b.text,'second');
  assert.deepEqual(b.versions,['first']);
  assert.deepEqual(b.links,a.links);
  assert.equal(combineNote(b,note('old'),note('old')).text,'second');
});

test('Reject unknown backup versions, corrupt entries and empty imports', () => {
  assert.throws(() => backup({'panel:favs':[]},999));
  for (const data of [{}, {'unsupported:key':true}, {'videos:invalid':true}, {'panel:favs':[null]}, {'notes:all':{bad:{text:0}}},
    {'url-cleaner:settings':{excluded:['bad/path']}}, {'videos:session':true},
    {'videos:settings':{simultaneous:0}}, {'panel:profiles':{dev:null}}]) assert.throws(() => backup(data));
  assert.deepEqual(buildBackup({'videos:session':true,'restore:rollback':{}}, ['videos','other']).data,{});
});

test('Merge retains favorites, note revisions, independent sites and exceptions', () => {
  const old = {'panel:favs':['links','videos'],'notes:all':{a:note('mine')},
    'url-cleaner:settings':{exceptions:[{site:'a',name:'ref'}],excluded:['a']}};
  const incoming = backup({'panel:favs':['videos','notes'],'notes:all':{a:note('other'),b:note('B')},
    'url-cleaner:settings':{exceptions:[{site:'a',name:'ref'},{site:'b',name:'ref'}],excluded:['b']}});
  const merged = mergeBackup(old,incoming);
  assert.deepEqual(merged['panel:favs'],['links','videos','notes']);
  assert.deepEqual(merged['notes:all'].a.versions,['other']);
  assert.equal(merged['notes:all'].b.text,'B');
  assert.equal(merged['url-cleaner:settings'].exceptions.length,2);
  assert.deepEqual(merged['url-cleaner:settings'].excluded,['a','b']);
  assert.deepEqual(preview({'panel:favs':['a'],'panel:language':'en'},{'panel:favs':['b'],'panel:recents':[]})
    .map(x => [x.add,x.change,x.remove]),[[1,1,1]]);
});

test('0.11 settings migrate without changing a strict profile or the queue limit', () => {
  const data = backup({'videos:queue-settings':{parallel:3,retries:0,notify:false},
    'url-cleaner:settings':{profile:'standard',onCopy:true,generic:true}});
  assert.equal(data['videos:settings'].simultaneous,3);
  assert.equal(data['url-cleaner:settings'].profile,'strict');
  assert.equal(data['url-cleaner:settings'].copy,true);
});

test('Replacement is rolled back if storage or a running service fails', async () => {
  const initial = {'panel:favs':['notes'],'settings:auto':false,'videos:session':true};
  for (const failure of ['write','apply','ok']) {
    const state = structuredClone(initial);
    let calls = 0, writes = 0;
    const storage = {
      async set(data) {
        if (++writes === 2 && failure === 'write') throw Error('quota');
        Object.assign(state,data);
      },
      async remove(keys) { for (const key of [keys].flat()) delete state[key]; }
    };
    const change = {'panel:favs':['media'],'panel:language':'fr'};
    const run = restoreData(storage,initial,change,'replace',async () => {
      if (++calls === 1 && failure === 'apply') throw Error('DNR');
    });
    if (failure === 'ok') {
      await run;
      assert.deepEqual(state,{...change,'videos:session':true});
    } else {
      await assert.rejects(run);
      assert.deepEqual(state,initial);
      if (failure === 'apply') assert.equal(calls,2);
    }
  }
});

test('Mixed links respect excluded destinations and paused referrers independently', () => {
  const settings = { profile:'strict',excluded:['keep.example'],pausedPages:['here.example'] };
  const one = 'https://keep.example/?source=chatgpt';
  assert.equal(cleanText(one+' https://clean.example/?source=chatgpt&id=1',settings).text,one+' https://clean.example/?id=1');
  assert.ok(cleanupRules(settings).some(r => r.action.type === 'allow' && r.condition.initiatorDomains?.includes('here.example')));
});

test('A stale history item cannot cause deletion of a different entry', async () => {
  let data = {};
  const history = createCleanupHistory({get:async()=>structuredClone(data),set:async v=>Object.assign(data,v)});
  await history.add([{site:'a',removed:['ref']}],'copy',100);
  const item = data['url-cleaner:history'][0];
  await Promise.all([history.add([{site:'b',removed:['ref']}],'copy',120),history.forget(item)]);
  await history.forget(item);
  assert.deepEqual(data['url-cleaner:history'].map(e=>e.site),['b']);
});

test('No cookie access for disabled, private or automatic video checks, even after a sign-in error', async t => {
  const previous = globalThis.chrome;
  t.after(() => { globalThis.chrome = previous; });
  let reads = 0, allowed = false, privateTab = false;
  const sent = [], url = 'https://www.youtube.com/watch?v=example';
  globalThis.chrome = {
    storage:{local:{get:async()=>({'videos:session':allowed})}},tabs:{get:async()=>({url,incognito:privateTab})},
    cookies:{getAllCookieStores(){ reads++; return []; }},
    runtime:{connectNative(){
      let receive;
      return {onMessage:{addListener(f){receive=f;}},onDisconnect:{addListener(){}},disconnect(){},
        postMessage(req){ sent.push(req); receive({type:'result',ok:false,error:'Sign in to confirm'}); }};
    }}
  };
  for (const automatic of [false,true,false]) {
    await assert.rejects(inspectWithYtDlp({url,tabId:1,automatic,useYouTubeSession:true}),/Sign in/);
    privateTab = allowed;
    allowed = true;
  }
  assert.equal(reads,0);
  assert.deepEqual(sent,Array(3).fill({action:'inspect',url}));
});

test('Partial videos, missing tracks and unknown file availability stay distinct', () => {
  const rows = mergeRows([], [{id:'a',state:'done',missingSegments:1},{id:'b',state:'done',missingSubtitles:1},
    {id:'c',state:'done',native:true}]);
  assert.equal(filterRows(rows,{state:'done'}).length,1);
  for (const state of ['incomplete','subtitles']) {
    const found = filterRows(rows,{state});
    assert.equal(found.length,1);
    assert.equal(outcome(found[0]),state);
    assert.ok(advice(found[0]));
  }
  assert.ok(rows.every(row=>row.available === null));
  assert.equal(outcome({state:'done',warn:'3 missing segment(s) in the file.'}),'incomplete');
});

test('Troubleshooting distinguishes sources, access, format and protection', () => {
  const errors = ['Unsupported URL','403','Sign in to confirm','DRM','Requested format is not available','native host'];
  assert.equal(new Set(errors.map(explain)).size,errors.length);
  assert.match(explain('DRM encrypted'),/provider/);
});

test('Profile switching isolates layout and favorites, and intent search tolerates accents', () => {
  const data = switchProfile({'panel:favs':['notes']},'media');
  data['panel:favs'].push('watch');
  data['panel:layout'].compact = true;
  const personal = switchProfile(data,'personal');
  assert.deepEqual(personal['panel:favs'],['notes']);
  const media = switchProfile(personal,'media');
  assert.ok(media['panel:favs'].includes('watch'));
  assert.ok(media['panel:layout'].compact);
  const list = ['studio','downloads'].map(id=>({id,name:id,description:''}));
  assert.equal(searchModules(list,'alléger une photo')[0].id,'studio');
  assert.equal(searchModules(list,'comparer deux fichiers')[0].id,'downloads');
});
