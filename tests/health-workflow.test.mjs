import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Exercise the real job guard against trusted, pre-launch, and foreign events.
const workflow=readFileSync(new URL('../.github/workflows/health.yml',import.meta.url),'utf8');
const expression=workflow.match(/  health:\n    if: >-\n([\s\S]*?)    runs-on:/)?.[1];
assert.ok(expression,'Health workflow must have an explicit automatic-run guard');
const enabled=new Function('github','vars',`return (${expression.trim()});`);
const repository='jasonnees/mosaic-intelligence-public';

for(const [event,live,source,branch,expected] of [
  ['schedule','true',repository,'main',true],
  ['schedule','false',repository,'main',false],
  ['schedule','',repository,'main',false],
  ['workflow_dispatch','false',repository,'main',true],
  ['workflow_run','true',repository,'main',true],
  ['workflow_run','false',repository,'main',false],
  ['workflow_run','true','foreign/repository','main',false],
  ['workflow_run','true',repository,'feature',false],
]){
  test(`health eligibility: ${event}, live=${live}, ${source}:${branch}`,()=>{
    const github={event_name:event,repository,event:{repository:{default_branch:'main'}}};
    if(event==='workflow_run')github.event.workflow_run={head_repository:{full_name:source},head_branch:branch,name:"Refresh data and deploy Mosaic Income",event:"push"};
    assert.equal(enabled(github,{SITE_LIVE:live}),expected);
  });
}

for(const file of ['automation-audit','browser']){
  const upstream=readFileSync(new URL('../.github/workflows/'+file+'.yml',import.meta.url),'utf8');
  const name=upstream.match(/^name: (.+)$/m)[1];
  test('health fallback follows only trusted scheduled completions of '+name,()=>{
    assert.ok(workflow.includes("      - '"+name+"'"));
    const run={name,head_repository:{full_name:repository},head_branch:'main',event:'schedule'};
    const eligible=(patch={},live='true')=>enabled({event_name:'workflow_run',repository,event:{
      repository:{default_branch:'main'},workflow_run:{...run,...patch}}},{SITE_LIVE:live});
    assert.equal(eligible(),true);
    assert.equal(eligible({},'false'),false);
    for(const event of ['push','workflow_dispatch','pull_request','workflow_run'])assert.equal(eligible({event}),false);
    assert.equal(eligible({head_repository:{full_name:'other/repo'}}),false);
    assert.equal(eligible({head_branch:'other'}),false);
  });
}
