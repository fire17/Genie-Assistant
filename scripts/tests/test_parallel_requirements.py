"""Regression cases for independent requirements edits in the release queue."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
from parallel_requirements import merge_requirements


def item(uid):
    return {"id": uid, "note": "unpublished text", "progress": 20}


def fixture():
    return {
        "reviewed": "2026-12-20",
        "areas": [{
            "id": "G1", "rank": 1,
            "branches": [
                {"id": "A", "items": [item("X"), item("Y"), item("Z")]},
                {"id": "B", "items": [item("W")]},
                {"id": "C", "items": [item("V")]},
            ],
        }],
    }


def items(tree, index=0):
    return tree["areas"][0]["branches"][index]["items"]


def merge(*trees):
    return json.loads(merge_requirements(*(json.dumps(t).encode() for t in trees)))


class RequirementsMerge(unittest.TestCase):
    def setUp(self):
        self.base = fixture()
        self.ours, self.theirs = deepcopy(self.base), deepcopy(self.base)
        self.left, self.right = items(self.ours), items(self.theirs)

    def merged(self):
        return merge(self.base, self.ours, self.theirs)

    def conflict(self, path):
        for left, right in ((self.ours, self.theirs), (self.theirs, self.ours)):
            with self.assertRaisesRegex(ValueError, path) as caught:
                merge(self.base, left, right)
            self.assertNotIn("unpublished", str(caught.exception))

    def test_real_tree_round_trip_and_separate_changes(self):
        raw = (SCRIPTS.parent / "requirements.json").read_bytes()
        self.assertEqual(merge_requirements(raw, raw, raw), raw)
        expected = json.loads(raw)
        left, right = deepcopy(expected), deepcopy(expected)
        items(expected)[0]["note"] = items(left)[0]["note"] = "בדיקה"
        items(expected)[-1]["request"] = items(right)[-1]["request"] = "Independent edit"
        self.assertEqual(merge(json.loads(raw), left, right), expected)

    def test_insertions_at_start_middle_end_keep_each_side_in_order(self):
        self.left[1:1] = [item("L1"), item("L2")]
        self.right[1:1] = [item("R1"), item("R2")]
        self.right.insert(0, item("First"))
        self.left.append(item("Last"))
        ids = [x["id"] for x in items(self.merged())]
        self.assertEqual(ids, ["First", "X", "L1", "L2", "R1", "R2", "Y", "Z", "Last"])

    def test_matching_additions_and_independent_branch_additions(self):
        for tree, name in ((self.ours, "D"), (self.theirs, "E")):
            items(tree).append(item("Same"))
            tree["areas"][0]["branches"].append({"id": name, "items": [item(name + "-1")]})
        result = self.merged()
        self.assertEqual([x["id"] for x in items(result)], ["X", "Y", "Z", "Same"])
        self.assertEqual([b["id"] for b in result["areas"][0]["branches"]], list("ABCDE"))

    def test_independent_fields_and_latest_date(self):
        self.ours["reviewed"] = "2026-12-23"
        self.theirs["reviewed"] = "2026-12-21"
        del self.left[0]["note"]
        self.right[0]["progress"] = 60
        self.right[0]["vision"] = 4
        result = self.merged()
        self.assertEqual(items(result)[0], {"id": "X", "progress": 60, "vision": 4})
        self.assertEqual(result["reviewed"], "2026-12-23")
        self.assertEqual(result, merge(self.base, self.theirs, self.ours))

    def test_date_cannot_go_backwards(self):
        self.theirs["reviewed"] = "2026-12-11"
        self.assertEqual(self.merged(), self.base)

    def test_invalid_date_is_rejected(self):
        self.ours["reviewed"] = "2026-02-29"
        self.conflict("reviewed")

    def test_conflicting_fields(self):
        self.left[0]["note"] = "unpublished one"
        self.right[0]["note"] = "unpublished two"
        self.conflict("X.note")
        del self.right[0]["note"]
        self.conflict("X.note")

    def test_conflicting_new_ids(self):
        self.left.append(item("New"))
        self.right.append({"id": "New", "note": "other"})
        self.conflict("New")
        self.right.pop()
        items(self.theirs, 1).append(item("New"))
        self.conflict("New")

    def test_duplicate_ids_are_rejected_globally_even_in_unchanged_inputs(self):
        for uid in ("G1", "A", "X"):
            data = fixture()
            items(data, 1).append(item(uid))
            with self.assertRaisesRegex(ValueError, "duplicate ID"):
                merge(data, data, data)

    def test_duplicate_and_conflicting_area_ranks(self):
        for tree, name in ((self.ours, "G2"), (self.theirs, "G3")):
            tree["areas"].append({"id": name, "rank": 2, "branches": []})
        self.conflict("rank")
        self.ours["areas"][0]["rank"] = 2
        self.theirs["areas"][0]["rank"] = 3
        self.conflict("G1.rank")

    def test_boolean_cannot_silently_replace_a_rank(self):
        self.theirs["areas"][0]["rank"] = True
        self.conflict("rank")

    def test_delete_and_unrelated_addition(self):
        self.left.pop(0)
        self.right.insert(1, item("Other"))
        self.assertEqual([i["id"] for i in items(self.merged())], ["Other", "Y", "Z"])

    def test_delete_vs_edit_or_reorder(self):
        self.left.pop(0)
        self.right[0]["progress"] = 40
        self.conflict("X")
        self.right[0]["progress"] = 20
        self.right.append(self.right.pop(0))
        self.conflict("X")

    def test_delete_branch_vs_added_descendant(self):
        self.ours["areas"][0]["branches"].pop(0)
        self.right.append(item("New"))
        self.conflict("A")

    def test_move_preserves_concurrent_field_edit(self):
        items(self.ours, 1).append(self.left.pop(1))
        self.right[1]["progress"] = 90
        result = self.merged()
        self.assertEqual([i["id"] for i in items(result)], ["X", "Z"])
        self.assertEqual(items(result, 1)[1], self.right[1])

    def test_conflicting_destinations_or_deletion(self):
        items(self.ours, 1).append(self.left.pop(1))
        items(self.theirs, 2).append(self.right.pop(1))
        self.conflict("Y")
        items(self.theirs, 2).pop()
        self.conflict("Y")

    def test_reorder_and_insertion_with_unambiguous_gap(self):
        self.left[0], self.left[1] = self.left[1], self.left[0]
        self.right.append(item("Tail"))
        self.assertEqual([i["id"] for i in items(self.merged())], ["Y", "X", "Z", "Tail"])
        self.right.insert(1, item("Middle"))
        self.conflict("A.items")

    def test_move_to_other_parent_vs_reordering_same_item(self):
        items(self.ours, 1).append(self.left.pop(1))
        self.right.insert(0, self.right.pop(1))
        self.conflict("Y")

    def test_incompatible_sibling_reorders(self):
        self.left.insert(0, self.left.pop(1))
        self.right.append(self.right.pop(1))
        self.conflict("A.items")

    def test_malformed_inputs_do_not_echo_payload(self):
        for invalid in (b'{"unpublished":', b'{"unpublished":1,"unpublished":2}', b"\xff"):
            with self.assertRaisesRegex(ValueError, "^requirements.json: invalid JSON$"):
                merge_requirements(invalid, b"{}", b"{}")


if __name__ == "__main__":
    unittest.main()
