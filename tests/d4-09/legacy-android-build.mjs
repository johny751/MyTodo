// Preserve old builders byte-for-byte while assigning honest versions in the new workflow.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {prepareFlowDiagnostics} from '../d4-08/android/diagnostics/prepare-flow-diagnostics.mjs';
import {prepareD405NotificationAdapter} from './android/d405-notification-adapter.mjs';
const e=process.env,root=process.cwd(),[kind,input,output]=process.argv.slice(2);
if(e.GITHUB_ACTIONS!=='true'||e.GITHUB_REF!=='refs/heads/d4/d4-09-design-candidate-1'||e.EXPECTED_SOURCE_SHA!==e.GITHUB_SHA||execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()!==e.GITHUB_SHA)throw Error('D409 exact Actions identity required');
if(!['d403','d405'].includes(kind)||!input||!output)throw Error('Usage: legacy-android-build.mjs d403|d405 HTML OUTPUT');
const temp=await fs.realpath(e.RUNNER_TEMP),work=path.join(temp,'d409-'+kind+'-build-adapter');await fs.mkdir(work);
const originalPrepare=kind==='d403'?'prototypes/d4-03-platforms/prepare.mjs':'android/d405/prepare.mjs';
const originalBuild=kind==='d403'?'prototypes/d4-03-platforms/build-android.sh':'android/d405/build-android-d405.sh';
const originalHistory=kind==='d403'?'prototypes/d4-03-platforms/version-history.json':'android/d405/version-history.json';
const read=p=>fs.readFile(path.join(root,p),'utf8'),hash=b=>createHash('sha256').update(b).digest('hex');
let prepare=await read(originalPrepare),build=await read(originalBuild),history=JSON.parse(await read(originalHistory));
let testAdapter=null,flowDiagnostics=null,legacyTestAdapter=null,lifecycleBackAdapter=null;
const prior={sourceSHA:'04c525c55fc136ad1b960b5d727dab3c5e3165fd',runId:'45743320346',runAttempt:'1',buildTimeUTC:kind==='d403'?'2026-11-26T02:36:02.285Z':'2026-11-26T02:36:03.559Z',versionName:kind==='d403'?'0.3.30':'0.5.3',versionCode:kind==='d403'?403030:405003,changes:['冻结04c525c已交付的隔离候选；原测试及原始失败证据保留；未批准生产使用。']};
if(kind==='d405')Object.assign(prior,{packageName:'local.gxtodo.d405candidate',syntheticOnly:true,stableSigning:false,productionSync:false,released:false,accepted:false,status:'CANDIDATE_TESTED',statusText:'隔离模拟器15项通过；人工指出功能缺口，进入D408整改。'});
const entries=kind==='d403'?history.versions:history;
if(entries.some(x=>x.versionCode===prior.versionCode))throw Error('Adapter previous-version entry already exists; review offset/history');
entries.unshift(prior);
const acceptedPrior={sourceSHA:'7c217d8779ccf21e13733b28868e015e9cfd693a',runId:'46018074859',runAttempt:'1',
  buildTimeUTC:kind==='d403'?'2026-11-27T14:42:24.358Z':'2026-11-27T14:42:15.669Z',
  versionName:kind==='d403'?'0.3.39':'0.5.12',versionCode:kind==='d403'?403039:405012,
  changes:['D408最终隔离回归辅助APK，原套件58/58或15/15；原始运行与失败历史保留，未获得生产准入。']};
if(kind==='d405')Object.assign(acceptedPrior,{packageName:'local.gxtodo.d405candidate',syntheticOnly:true,stableSigning:false,productionSync:false,released:false,accepted:false,status:'CANDIDATE_TESTED',statusText:'最终D408源码的辅助隔离原生服务回归通过；不是本轮新UI验收。'});
if(entries.some(x=>x.versionCode===acceptedPrior.versionCode))throw Error('Verified D408 final history already exists; review ordinal');
entries.unshift(acceptedPrior);
const historyFile=path.join(work,'known-history.json');await fs.writeFile(historyFile,JSON.stringify(history,null,2)+'\n');
const edits=[];
function replaceOnce(oldValue,newValue,reason){if(prepare.split(oldValue).length!==2)throw Error('Frozen builder seam changed: '+reason);prepare=prepare.replace(oldValue,newValue);edits.push({old:oldValue,replacement:newValue,reason});}
if(kind==='d403'){
 replaceOnce("const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),e=process.env;",'const root='+JSON.stringify(root)+',e=process.env;','Generated preparation stays bound to source checkout');
 replaceOnce("const versionOffset=e.GITHUB_REF==='refs/heads/d4/native-integration-candidate-1'?27:0;",'const versionOffset=39;','New workflow counter adds to actual prior 403039; real GITHUB_RUN_NUMBER remains unchanged');
 replaceOnce("path.join(root,'prototypes/d4-03-platforms/version-history.json')",JSON.stringify(historyFile),'Retain all old history plus verified final frozen build');
}else{
 replaceOnce("const versionCode = 405000 + Number(e.GITHUB_RUN_NUMBER), versionName = '0.5.' + e.GITHUB_RUN_NUMBER;","const d409LegacyOrdinal=12+Number(e.GITHUB_RUN_NUMBER),versionCode=405000+d409LegacyOrdinal,versionName='0.5.'+d409LegacyOrdinal;",'New workflow counter adds to actual prior 405012; real GITHUB_RUN_NUMBER remains unchanged');
 replaceOnce("'android/d405/version-history.json'",JSON.stringify(historyFile),'Retain all old history plus verified final frozen build');
}
const generated=path.join(work,'prepare.mjs');await fs.writeFile(generated,prepare);
const call='node '+originalPrepare+' "$demo" "$out"';if(build.split(call).length!==2)throw Error('Frozen build invocation changed');
const quote=s=>"'"+s.replace(/'/g,"'\\''")+"'";
if(kind==='d405'){
 testAdapter=await prepareD405NotificationAdapter({root,outputDirectory:path.join(work,'d405-test-adapter'),env:e});
 const frozenTestSources="find tests/d4-05/android -name '*.java' -print > \"$out/test-java-sources.txt\"";
 if(build.split(frozenTestSources).length!==2)throw Error('Frozen D405 test-source invocation changed');
 const adaptedTestSources=`find ${quote(testAdapter.adapterDirectory)} -name '*.java' -print > "$out/test-java-sources.txt"`;
 build=build.replace(frozenTestSources,adaptedTestSources);
}
build=build.replace(call,'node '+quote(generated)+' \"$demo\" \"$out\"');
if(kind==='d403'){
 const prepared=await prepareFlowDiagnostics(root,work,build);build=prepared.build;flowDiagnostics=prepared.receipt;
 const relative='tests/d4-03-platforms/android/local/gxtodo/d403preview/tests/PreviewInstrumentation.java';
 const expectedBlob='3cf7f4c5c78bcd7693686f6c036ed044e8d1c13f';
 const actualBlob=execFileSync('git',['rev-parse','HEAD:'+relative],{encoding:'utf8'}).trim();
 if(actualBlob!==expectedBlob)throw Error('Frozen D403 PreviewInstrumentation blob changed');
 const original=await fs.readFile(path.join(root,relative));
 let adapted=original.toString('utf8');
 const originalTap='private void tap(String selector) throws Exception { point(selector,true);SystemClock.sleep(200);float[] p=point(selector,false);gesture(p[0],p[1],p[0],p[1],0,0);settle(); }';
 const adaptedTap=`private void tap(String selector) throws Exception {
        boolean tagToProjectFocusHandoff="[data-catalog='projects'] [role=combobox]".equals(selector)
            && Boolean.TRUE.equals(js("document.activeElement&&document.activeElement.getAttribute('name')==='tagQuery'"));
        boolean keyboardDependentControl=selector.contains("button[type=submit]")
            || "[data-form=personal-feedback] [name=images]".equals(selector)
            || "[data-form=work-attachment] [name=attachments]".equals(selector);
        boolean templateRestoreProbe=selector.contains("[data-action=work-restore-templates]");
        if(keyboardDependentControl)dismissImeIfVisible();
        point(selector,true);
        if(!tagToProjectFocusHandoff)SystemClock.sleep(200);
        float[] p=point(selector,false);
        JSONObject targetBefore=null;
        String templateId=null;
        if(templateRestoreProbe){
            targetBefore=(JSONObject)js("(function(){var e=document.querySelector("+JSONObject.quote(selector)+"),r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2),a=hit&&hit.closest('[data-action]');return {route:D4Prototype.getRoute(),id:e.dataset.id||null,connected:e.isConnected,disabled:!!e.disabled,visible:!!(r.width&&r.height),hitMatches:!!hit&&(hit===e||e.contains(hit)),hitAction:a&&a.dataset.action||null,hitId:a&&a.dataset.id||null,rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom}};})()");
            templateId=targetBefore.getString("id");
            js("(function(){var rows=[],types=['pointerdown','pointerup','pointercancel','touchstart','touchend','touchcancel','click'];function sample(e){if(rows.length>=32)return;var target=e.target,action=target.closest&&target.closest('[data-action]'),touch=e.changedTouches&&e.changedTouches[0];rows.push({type:e.type,trusted:e.isTrusted,action:action&&action.dataset.action||null,id:action&&action.dataset.id||null,target:target.tagName,pointerType:e.pointerType||null,x:Number.isFinite(e.clientX)?e.clientX:touch?touch.clientX:null,y:Number.isFinite(e.clientY)?e.clientY:touch?touch.clientY:null,performanceMillis:performance.now()});}types.forEach(t=>document.addEventListener(t,sample,true));window.__d409TemplateRestoreTapTrace={read:()=>rows,dispose:()=>types.forEach(t=>document.removeEventListener(t,sample,true))};return true;})()");
        }
        gesture(p[0],p[1],p[0],p[1],templateRestoreProbe?60:0,0);settle();
        if(templateRestoreProbe){
            Object trace=js("(function(){var t=window.__d409TemplateRestoreTapTrace;if(!t)return null;var rows=t.read();t.dispose();delete window.__d409TemplateRestoreTapTrace;return rows;})()");
            JSONObject targetAfter=(JSONObject)js("(function(){var e=document.querySelector("+JSONObject.quote(selector)+"),t=D4Prototype.repo.demo.templates.find(t=>t.id==="+JSONObject.quote(templateId)+");return {route:D4Prototype.getRoute(),connected:!!e,archived:t?!!t.archived:null,enabled:t?!!t.enabled:null};})()");
            write("d403-template-restore-tap.json",new JSONObject().put("selector",selector).put("targetBefore",targetBefore).put("targetAfter",targetAfter).put("holdMs",60).put("domEvents",trace).toString(2));
        }
    }`;
 if(adapted.split(originalTap).length!==2)throw Error('Frozen Android tap-helper seam changed');
 adapted=adapted.replace(originalTap,adaptedTap);
 if(adapted.split(adaptedTap).length!==2||!Buffer.from(adapted.replace(adaptedTap,originalTap)).equals(original))throw Error('D403 tap adapter changed content beyond its declared replacement');
 const generatedPath=path.join(work,'PreviewInstrumentation.java');await fs.writeFile(generatedPath,adapted);
 const lifecycleRelative='tests/d4-03-platforms/android/local/gxtodo/d403preview/tests/NativeSelectionLifecycleChecks.java';
 const lifecycleBlob='fb63198d98af18a01a824ff35868969f71147c04';
 const actualLifecycleBlob=execFileSync('git',['rev-parse','HEAD:'+lifecycleRelative],{encoding:'utf8'}).trim();
 if(actualLifecycleBlob!==lifecycleBlob)throw Error('Frozen D403 native-selection lifecycle source blob changed');
 const lifecycleOriginal=await fs.readFile(path.join(root,lifecycleRelative));
 const lifecycleBefore='h.back();awaitMain();';
 const lifecycleAfter='if(!h.instrumentation().getUiAutomation().performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK))throw new AssertionError("System Back action was not accepted");awaitMain();';
 let lifecycleAdapted=lifecycleOriginal.toString('utf8');
 if(lifecycleAdapted.split(lifecycleBefore).length!==2)throw Error('Frozen NativeSelectionLifecycleChecks system-Back seam changed');
 lifecycleAdapted=lifecycleAdapted.replace(lifecycleBefore,lifecycleAfter);
 if(lifecycleAdapted.split(lifecycleAfter).length!==2||!Buffer.from(lifecycleAdapted.replace(lifecycleAfter,lifecycleBefore)).equals(lifecycleOriginal))throw Error('D403 lifecycle adapter changed content beyond its declared replacement');
 const lifecycleGeneratedPath=path.join(work,'NativeSelectionLifecycleChecks.java');await fs.writeFile(lifecycleGeneratedPath,lifecycleAdapted);
 lifecycleBackAdapter={kind:'d409-d403-single-system-back-test-adapter',source:{path:lifecycleRelative,blob:actualLifecycleBlob,sha256:hash(lifecycleOriginal)},generated:{path:lifecycleGeneratedPath,sha256:hash(Buffer.from(lifecycleAdapted))},replacement:{original:lifecycleBefore,generated:lifecycleAfter,occurrences:1},reason:'Use one accepted Android system Back action across the native Activity transition; the frozen helper sends a DOWN/UP pair that can deliver its second event after the WebView Activity resumes.'};
 const sourceListAdapter=path.join(work,'d403-autocomplete-source-list.mjs');
 await fs.writeFile(sourceListAdapter,`import fs from 'node:fs/promises';\nconst file=process.argv[2],sourceSHA=${JSON.stringify(e.GITHUB_SHA)};\nconst replacements=${JSON.stringify([{original:relative,generated:generatedPath,sourceBlob:actualBlob,kind:'d409-d403-ime-scroll-handoff-adapter'},{original:lifecycleRelative,generated:lifecycleGeneratedPath,sourceBlob:actualLifecycleBlob,kind:'d409-d403-single-system-back-test-adapter'}])};\nconst text=await fs.readFile(file,'utf8'),rows=text.trimEnd().split('\\n');\nfor(const item of replacements){if(rows.filter(x=>x===item.original).length!==1||rows.includes(item.generated))throw Error('D403 generated source-list replacement must occur exactly once: '+item.kind);}\nconst adapted=rows.map(x=>{const item=replacements.find(y=>y.original===x);return item?item.generated:x;});\nfor(const item of replacements){if(adapted.filter(x=>x===item.generated).length!==1||adapted.includes(item.original))throw Error('D403 generated source is not uniquely selected: '+item.kind);}\nawait fs.writeFile(file,adapted.join('\\n')+'\\n');\nawait fs.writeFile(file+'.d409-test-adapters.json',JSON.stringify({sourceSHA,replacements,originalInputCount:rows.length,generatedInputCount:adapted.length,originalAssertionsChanged:false,productSourcesChanged:false},null,2)+'\\n');\n`);
 const flowSourceListCall='node '+quote(flowDiagnostics.sourceListAdapter.path)+' \"$out/test-java-sources.txt\"';
 if(build.split(flowSourceListCall).length!==2)throw Error('D403 flow source-list adapter call changed');
 build=build.replace(flowSourceListCall,flowSourceListCall+'\nnode '+quote(sourceListAdapter)+' \"$out/test-java-sources.txt\"');
 legacyTestAdapter={kind:'d409-d403-hosted-native-tap-diagnostic-adapter',source:{path:relative,blob:actualBlob,sha256:hash(original)},generated:{path:generatedPath,sha256:hash(Buffer.from(adapted))},replacement:{original:originalTap,generated:adaptedTap,selector:"[data-catalog='projects'] [role=combobox]",condition:"tagQuery remains the active element",occurrences:1},targetedProbe:{selector:'[data-action=work-restore-templates]',holdMs:60,receipt:'d403-template-restore-tap.json',recordsTargetStateAndTrustedPointerTouchClickEvents:true},keyboardDismissal:{selectors:['button[type=submit]','[data-form=personal-feedback] [name=images]','[data-form=work-attachment] [name=attachments]'],condition:'Observed Android IME is visible',action:'One system Back followed by the existing IME-hidden assertion',originalAssertionsChanged:false},timing:'Preserve the single scroll and single native tap. Dismiss only an observed visible IME before form-submit or file-picker taps. Skip only the 200ms keyboard-to-project focus delay at its existing exact selector. For the one template-restore tap, hold ACTION_DOWN for 60ms before its sole ACTION_UP and record target state plus trusted DOM input events. All other taps retain the original timing.',originalAssertionsChanged:false,originalInputCallCountChanged:false,originalTapCallCountChanged:false,originalFilesModified:false,sourceListAdapter:{path:sourceListAdapter,sha256:hash(await fs.readFile(sourceListAdapter))}};
}
const shell=path.join(work,'build.sh');await fs.writeFile(shell,build);
await fs.writeFile(path.join(work,'adapter-receipt.json'),JSON.stringify({sourceSHA:e.GITHUB_SHA,runId:e.GITHUB_RUN_ID,runAttempt:e.GITHUB_RUN_ATTEMPT,actualRunNumber:e.GITHUB_RUN_NUMBER,regressionOnly:true,kind,edits,originalPrepare:{path:originalPrepare,sha256:hash(await fs.readFile(originalPrepare))},originalBuild:{path:originalBuild,sha256:hash(await fs.readFile(originalBuild))},generatedPrepareSHA256:hash(prepare),generatedBuildSHA256:hash(build),priorVerifiedBuilds:[acceptedPrior,prior],testAdapter:testAdapter?.receipt||null,flowDiagnostics,legacyTestAdapter,lifecycleBackAdapter,productionSigning:false,originalFilesModified:false},null,2)+'\n');
const code=await new Promise((resolve,reject)=>{const child=spawn('bash',[shell,input,output],{cwd:root,env:e,stdio:'inherit'});child.on('error',reject);child.on('exit',resolve);});
if(code===0&&legacyTestAdapter){
 const sourceList=await fs.readFile(path.join(output,'test-java-sources.txt'));
 const compiledSources=sourceList.toString('utf8').trim().split(/\r?\n/).filter(Boolean);
 if(compiledSources.filter(file=>file===legacyTestAdapter.generated.path).length!==1||compiledSources.includes(legacyTestAdapter.source.path)||compiledSources.filter(file=>file===lifecycleBackAdapter.generated.path).length!==1||compiledSources.includes(lifecycleBackAdapter.source.path))throw Error('D403 test APK did not compile the exact D409-adapted frozen test copies');
 await fs.writeFile(path.join(output,'d403-ime-sequence-adapter-receipt.json'),JSON.stringify({...legacyTestAdapter,status:'compiled',compiledTestSourcePaths:compiledSources,testSourceListSha256:hash(sourceList)},null,2)+'\n',{flag:'wx'});
}
if(code===0&&testAdapter){
 const sourceList=await fs.readFile(path.join(output,'test-java-sources.txt'));
 const compiledSources=sourceList.toString('utf8').trim().split(/\r?\n/).filter(Boolean);
 if(compiledSources.length!==1||compiledSources[0]!==testAdapter.adapterSourcePath)throw Error('D405 test APK did not compile the exact D409 adapter source');
 const testApkBytes=await fs.readFile(path.join(output,'mytodo-d4-05-native-tests.apk'));
 const finalReceipt={...testAdapter.receipt,status:'compiled',testApkBytes:testApkBytes.length,testApkSha256:hash(testApkBytes),testSourceListSha256:hash(sourceList),compiledTestSourcePaths:compiledSources};
 await fs.writeFile(path.join(output,'d405-test-adapter-receipt.json'),JSON.stringify(finalReceipt,null,2)+'\n',{flag:'wx'});
}
if(code!==0)process.exitCode=code||1;
