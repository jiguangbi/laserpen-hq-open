// GitHub Free: explicit owner dispatch, confirmed main SHA; no Environment dependency.
import {execFileSync} from 'node:child_process';
import {approval} from './orchestrator.mjs';
const repo='jiguangbi/laserpen-hq-open',owner='jiguangbi';
const workflow=`${repo}/.github/workflows/intelligence-production.yml@refs/heads/main`;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
export function manualGuard(e){
 if(e.GITHUB_REPOSITORY!==repo||e.GITHUB_REPOSITORY_OWNER!==owner)throw Error('official_repository_required');
 if(e.GITHUB_EVENT_NAME!=='workflow_dispatch'||e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_WORKFLOW_REF!==workflow)throw Error('owner_main_dispatch_required');
 if(e.GITHUB_ACTOR!==owner||e.GITHUB_TRIGGERING_ACTOR!==owner)throw Error('repository_owner_approval_required');
 if(!sha(e.GITHUB_SHA)||e.GITHUB_WORKFLOW_SHA!==e.GITHUB_SHA)throw Error('main_workflow_commit_required');
 if(!sha(e.RELEASE_SHA)||!sha(e.CF_APPROVED_RELEASE_SHA)||e.RELEASE_SHA!==e.CF_APPROVED_RELEASE_SHA)throw Error('confirmed_release_sha_required');
 approval(e.OPERATION,e.CONFIRMATION,e.MUSE_PRODUCTION_CONFIRMED);
 if(e.OPERATION==='activate-scan'&&e.CF_SCAN_ACTIVATION_APPROVED_SHA!==e.RELEASE_SHA)throw Error('separate_scan_activation_approval_required');
 return e.RELEASE_SHA;
}
export function assertMainAncestry(cwd,release,controller){
 if(!sha(release)||!sha(controller))throw Error('full_main_commit_required');
 for(const s of [release,controller])try{execFileSync('git',['-C',cwd,'merge-base','--is-ancestor',s,'refs/remotes/origin/main'],{stdio:'ignore'});}catch{throw Error('commit_not_on_current_main');}
}
