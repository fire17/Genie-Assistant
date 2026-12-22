"""Stream visual properties to consenting Genie clients paired to this host.

The first stdin line selects {"targets":["channel",...]} or {"targets":"all"}.
Each following line is a JSON object of visual changes. The audience freezes
on the first line. Stop and run again to include a new phone or new session.
No chat text, peer keys, or phone session IDs appear in the output.
"""
import asyncio
import importlib.util
import json
from pathlib import Path
import re
import sys

spec=importlib.util.spec_from_file_location("genie_peer",Path(__file__).resolve().parents[1]/"docs/genie-peer.py")
peer=importlib.util.module_from_spec(spec)
spec.loader.exec_module(peer)


async def batch(refs,operation):
    # Bound the number of live sockets and tasks per chunk, including offline peers.
    async def attempt(ref):
        try:return await operation(ref)
        except (OSError,ValueError,KeyError,TimeoutError,asyncio.IncompleteReadError):return {}
    results={}
    for i in range(0,len(refs),16):
        page=refs[i:i+16]
        results.update(zip(page,await asyncio.gather(*(attempt(ref) for ref in page))))
    return results


async def select(request):
    if type(request) is not dict or set(request)!={"targets"}:raise ValueError()
    targets=request["targets"]
    if targets=="all":
        targets=sorted(p.name for p in peer.HOME.iterdir()
                       if re.fullmatch("[a-f0-9]{12}",p.name) and not p.is_symlink() and p.is_dir())
    if type(targets) is not list or not all(type(ref) is str and re.fullmatch("[a-f0-9]{12}",ref) for ref in targets):
        raise ValueError()
    answers=await batch(list(dict.fromkeys(targets)),lambda ref:peer.client(ref,"designTarget"))
    return {ref:m["sid"] for ref,m in answers.items() if type(m.get("sid")) is str and re.fullmatch("[a-f0-9]{32}",m["sid"])}


async def broadcast(audience,changes):
    if not peer.valid_design(changes):raise ValueError()
    replies=await batch(list(audience),lambda ref:peer.client(ref,"designGroup",sid=audience[ref],changes=changes))
    count=sum(m.get("previewed") is True for m in replies.values())
    return dict(previewed=count,unconfirmed=len(audience)-count)


def read():
    line=sys.stdin.buffer.readline(4097)
    if len(line)>4096:raise ValueError()
    if not line:return None
    value=json.loads(line)
    if type(value) is not dict:raise ValueError()
    return value


async def main():
    audience=await select(read())
    print(json.dumps({"enrolled":len(audience)}),flush=True)
    if not audience:return 1
    while (changes:=read()) is not None:
        print(json.dumps(await broadcast(audience,changes)),flush=True)
    return 0


if __name__=="__main__":
    try:sys.exit(asyncio.run(main()))
    except (OSError,ValueError,RecursionError):
        sys.exit("No preview sent for the invalid or inaccessible input.")
