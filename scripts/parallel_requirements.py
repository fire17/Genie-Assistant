"""Three-way merge of Genie requirements. Generated tracker views are rebuilt separately."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
import json
from typing import Optional


_CHILDREN = ("areas", "branches", "items", None)
_MISSING = object()
_ROOT = ""  # Not a valid stable ID.


@dataclass
class _Node:
    parent: Optional[str]
    collection: Optional[str]
    row: dict

    def children(self):
        return [child["id"] for child in self.row[self.collection]]


def _object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate key")
    return result


def _read(raw):
    try:
        doc = json.loads(raw.decode("utf-8"), object_pairs_hook=_object)
    except (ValueError, RecursionError):
        raise ValueError("requirements.json: invalid JSON") from None
    try:
        if date.fromisoformat(doc["reviewed"]).isoformat() != doc["reviewed"]:
            raise ValueError
    except (KeyError, ValueError, TypeError):
        raise ValueError("requirements.json.reviewed: invalid date") from None

    nodes = {}

    def visit(key, row, depth, parent):
        collection = _CHILDREN[depth]
        nodes[key] = _Node(parent, collection, row)
        if collection is None:
            return
        path = f"{key or 'requirements.json'}.{collection}"
        if not isinstance(row.get(collection), list):
            raise ValueError(f"{path}: expected list")
        for child in row[collection]:
            uid = child.get("id") if isinstance(child, dict) else None
            if not isinstance(uid, str) or not uid.isascii() or not uid.replace("-", "").isalnum():
                raise ValueError(f"{path}: invalid ID")
            if uid in nodes:
                raise ValueError(f"{path}.{uid}: duplicate ID")
            visit(uid, child, depth + 1, key)

    visit(_ROOT, doc, 0, None)
    return nodes


def _choose(path, base, ours, theirs):
    # JSON booleans, integers and floats are distinct even when Python equates them.
    def same(a, b):
        return type(a) is type(b) and a == b

    if same(ours, theirs) or same(theirs, base):
        return ours
    if same(ours, base):
        return theirs
    raise ValueError(f"{path}: conflicting changes")


def _reordered(key, base, side):
    """Was the key moved relative to a surviving sibling in the same parent?"""
    parent = base[key].parent
    old, new = base[parent].children(), side[parent].children()
    old_before = set(old[:old.index(key)]).intersection(new)
    new_before = set(new[:new.index(key)]).intersection(old)
    return old_before != new_before


def _merge_node(key, base, ours, theirs):
    before, left, right = (tree.get(key) for tree in (base, ours, theirs))
    if before is None:
        if left and right and left != right:
            raise ValueError(f"{key}: conflicting additions")
        added = left or right
        return _Node(added.parent, added.collection, added.row.copy())
    if not left or not right:
        survivor = left or right
        if survivor and (before != survivor or _reordered(key, base, ours if left else theirs)):
            raise ValueError(f"{key}: deletion conflicts with edit or move")
        return None

    if before.collection != left.collection or before.collection != right.collection:
        raise ValueError(f"{key}: changed node type")
    parent = _choose(f"{key}.parent", before.parent, left.parent, right.parent)
    if parent != before.parent:
        for node, tree in ((left, ours), (right, theirs)):
            if node.parent == before.parent and _reordered(key, base, tree):
                raise ValueError(f"{key}: conflicting moves")

    row = {}
    for field in dict.fromkeys([*left.row, *right.row]):
        if field == before.collection:
            row[field] = []  # Fill after all parent changes are known.
            continue
        values = [n.row.get(field, _MISSING) for n in (before, left, right)]
        if key == _ROOT and field == "reviewed":
            row[field] = max(values)
        else:
            value = _choose(f"{key or 'requirements.json'}.{field}", *values)
            if value is not _MISSING:
                row[field] = value
    return _Node(parent, before.collection, row)


def _order(path, base, ours, theirs):
    """Keep shared siblings in order. Each gap takes main's additions, then incoming's."""
    shared = set(ours).intersection(theirs)
    backbone = _choose(path, *([x for x in seq if x in shared] for seq in (base, ours, theirs)))
    previous = dict(zip([*backbone, None], [None, *backbone]))
    gaps = defaultdict(list)
    for seq in (ours, theirs):
        pending = []
        last = None
        for key in [*seq, None]:
            if key is not None and key not in shared:
                pending.append(key)
                continue
            if pending:
                if previous[key] != last:
                    raise ValueError(f"{path}: insertion conflicts with reorder")
                gaps[key].extend(pending)
                pending = []
            last = key
    for key in backbone:
        yield from gaps[key]
        yield key
    yield from gaps[None]


def merge_requirements(base: bytes, ours: bytes, theirs: bytes) -> bytes:
    """Merge by stable ID, retaining independent edits even across a parent move."""
    trees = tuple(map(_read, (base, ours, theirs)))
    nodes = {}
    members = defaultdict(set)
    for key in dict.fromkeys(k for tree in trees for k in tree):
        node = _merge_node(key, *trees)
        if node:
            nodes[key] = node
            members[node.parent].add(key)

    for key, node in nodes.items():
        if node.collection is None:
            continue
        path = f"{key or 'requirements.json'}.{node.collection}"
        orders = [
            [child for child in tree[key].children() if child in members[key]] if key in tree else []
            for tree in trees
        ]
        node.row[node.collection] = [nodes[i].row for i in _order(path, *orders)]

    doc = nodes[_ROOT].row
    ranks = [a.get("rank") for a in doc["areas"]]
    if any(type(rank) is not int for rank in ranks) or sorted(ranks) != list(range(1, len(ranks) + 1)):
        raise ValueError("requirements.json.areas.rank: conflicting ranks")
    try:
        return (json.dumps(doc, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode()
    except (ValueError, RecursionError):
        raise ValueError("requirements.json: invalid value") from None
