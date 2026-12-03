"""Owner-authorized, one-time historical cleanup of previously removed files.
No historical contents, path lists, raw Git diagnostics or credentials enter logs.
All writable refs move atomically or none move. Current main tree must be identical.
"""
import base64, os, pathlib, re, subprocess, tempfile, sys

REPO = "scottjazdzewski/rail-and-rye-website"
BEFORE = "1224af0d443ae13f2e2f4689c10340a5af6b71b2"
AFTER = "9137c331a5b398426c4498151181d118df98a41e"
def need(ok, code):
    if not ok: raise RuntimeError(code)
def run(args, cwd=None, env=None, stage="git"):
    p = subprocess.run(args, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode:
        # Never expose raw git/filter diagnostics; they can contain private paths.
        raise RuntimeError(stage + "_failed_" + str(p.returncode))
    return p.stdout
def refs(cwd):
    rows=run(["git","for-each-ref","--format=%(objectname) %(refname)","refs/heads/","refs/tags/"],cwd).decode().splitlines()
    return dict((ref,oid) for oid,ref in (x.split(" ",1) for x in rows))
def remote_refs(url,env):
    rows=run(["git","ls-remote","--heads","--tags","--refs",url],env=env,stage="remote_inventory").decode().splitlines()
    return dict((ref,oid) for oid,ref in (x.split("\t",1) for x in rows))
def main():
    need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REF")=="refs/heads/main","repository_identity")
    token=os.environ.pop("CLEANUP_TOKEN")
    need(bool(token),"missing_ephemeral_token")
    url="https://github.com/"+REPO+".git"
    env=dict(os.environ)
    env.update({"GIT_TERMINAL_PROMPT":"0","GIT_CONFIG_COUNT":"1","GIT_CONFIG_KEY_0":"http.https://github.com/.extraheader","GIT_CONFIG_VALUE_0":"AUTHORIZATION: basic "+base64.b64encode(("x-access-token:"+token).encode()).decode()})
    with tempfile.TemporaryDirectory(prefix="rr-clean-") as work:
        root=pathlib.Path(work); mirror=root/"mirror.git"
        run(["git","clone","--mirror","--quiet",url,str(mirror)],env=env,stage="mirror_clone")
        old=refs(mirror)
        need(old==remote_refs(url,env),"mirror_inventory_mismatch")
        need(old.get("refs/heads/main")==os.environ.get("GITHUB_SHA"),"concurrent_main_change")
        need(len([r for r in old if r.startswith("refs/heads/")])>=281,"incomplete_branch_inventory")
        main_tree=run(["git","rev-parse","refs/heads/main^{tree}"],mirror).strip()
        deleted=run(["git","diff","--diff-filter=D","--name-only","-z",BEFORE,AFTER],mirror).decode().split("\0")
        paths=sorted(set(p for p in deleted if p))
        need(len(paths)>=45 and all("\n" not in p and "\r" not in p for p in paths),"cleanup_manifest_incomplete")
        # Match previously removed file identities in all commits; include archived directory variants.
        manifest=root/"paths.txt"
        manifest.write_text("\n".join(paths)+"\n",encoding="utf-8")
        print("HISTORY_PREFLIGHT_PASS",len(old),len(paths),flush=True)
        run(["git","filter-repo","--force","--sensitive-data-removal","--no-fetch","--replace-refs","delete-no-add","--invert-paths","--paths-from-file",str(manifest)],mirror,stage="filter")
        new=refs(mirror)
        need(set(new)==set(old),"unexpected_ref_loss")
        need(run(["git","rev-parse","refs/heads/main^{tree}"],mirror).strip()==main_tree,"website_tree_changed")
        # Every rewritten writable ref must lack the identified historical paths.
        # Include only writable refs here; provider-managed PR refs need separate server-side cleanup.
        verify=run(["git","log","--branches","--tags","--format=%H","--full-history","--",*paths],mirror,stage="historical_verification")
        need(not verify.strip(),"historical_paths_remain")
        need(remote_refs(url,env)==old,"concurrent_ref_change")
        changed=[ref for ref in sorted(old) if old[ref]!=new[ref]]
        need(bool(changed),"nothing_changed")
        args=["git","push","--atomic",*["--force-with-lease="+ref+":"+old[ref] for ref in changed],url,*[ref+":"+ref for ref in changed]]
        run(args[:2]+["--dry-run"]+args[2:],mirror,env,stage="atomic_push_preflight")
        print("HISTORY_REWRITE_VALIDATED",len(changed),flush=True)
        run(args,mirror,env,stage="atomic_push")
        need(remote_refs(url,env)==new,"remote_ref_readback_mismatch")
        print("WRITABLE_HISTORY_REWRITE_PASS",len(old),len(changed),"main_tree_unchanged",flush=True)
if __name__=="__main__":
    try: main()
    except Exception as e:
        # Only fixed diagnostic codes from RuntimeError are safe.
        print("HISTORY_CLEANUP_HOLD",str(e) if isinstance(e,RuntimeError) else type(e).__name__,flush=True)
        sys.exit(1)
