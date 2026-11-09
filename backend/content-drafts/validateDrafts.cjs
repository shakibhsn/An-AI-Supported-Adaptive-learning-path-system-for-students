// Same rules as tests/workedSolutions.test.ts, applied to the DRAFT files (no DB, no network).
const fs=require('fs'),path=require('path');let bad=0;const chk=(c,l)=>{if(!c){bad++;console.log('FAIL: '+l)}};
for(const c of ['os','ca','dbms']){
 const a=JSON.parse(fs.readFileSync(path.join(__dirname,'..','src/data/courses',c,'assessment.json'),'utf8'));
 const ps=(Array.isArray(a)?a:Object.values(a).flat()).filter(q=>q.questionType==='PROBLEM_SOLVING');
 const raw=JSON.parse(fs.readFileSync(path.join(__dirname,c,'workedSolutions.draft.json'),'utf8'));const s=raw.solutions,k=Object.keys(s);
 chk(/UNVERIFIED/.test(raw._status),c+' declared UNVERIFIED');
 chk(k.length===ps.length&&ps.every(q=>s[q.question]),c+' every question covered exactly once ('+k.length+'/'+ps.length+')');
 chk(k.every(x=>s[x].status==='UNVERIFIED'),c+' all UNVERIFIED');
 chk(k.every(x=>s[x].steps.length>=3&&s[x].steps.every(t=>t.trim().length>=15)),c+' >=3 real steps');
 chk(k.every(x=>s[x].markingCriteria.reduce((m,y)=>m+y.marks,0)===s[x].maxScore&&s[x].markingCriteria.every(y=>y.marks>=1)),c+' marking criteria sum to maxScore');
 chk(!k.some(x=>/TODO|lorem|placeholder|\.\.\.\.|xxx/i.test(JSON.stringify({e:s[x].explanation,st:s[x].steps,ex:s[x].example,a:s[x].answer}))),c+' no placeholder text (prose fields; marking criteria are copied verbatim from the existing question)');
 chk(!k.some(x=>/instructor[- ]approved|verified by|status.:.VERIFIED|PUBLISHED/i.test(JSON.stringify(s[x]).replace(/UNVERIFIED/g,''))),c+' no verified/published claim');
 chk(new Set(k.map(x=>JSON.stringify(s[x].steps))).size===k.length,c+' no identical solutions');
 chk(k.every(x=>s[x].explanation&&s[x].example),c+' explanation + example present');
 console.log(c,'ok count',k.length,'withAnswer',k.filter(x=>s[x].answer).length,'reviewerNotes',k.filter(x=>s[x].reviewerNote).length);
}
console.log(bad?bad+' FAILED':'ALL DRAFT CHECKS PASSED');process.exit(bad?1:0);
