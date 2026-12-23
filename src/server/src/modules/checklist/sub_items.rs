//! A to-do's sub-items form a tree: a sub-item can have sub-items of its own, down to MAX_SUB_DEPTH levels under the
//! to-do, so a list is at most three levels deep with the to-do itself. Ticks follow the tree: ticking a node ticks
//! everything under it, and a node with sub-items is done exactly while all of them are.

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::schema::{Schema, any, array, either, number, object, string};

/// Most sub-items one list (a to-do's, or a sub-item's) can have.
const MAX_SUB_ITEMS: i64 = 30;
/// Levels of sub-items under a to-do: a sub-item and its own sub-items.
const MAX_SUB_DEPTH: i64 = 2;

/// A sub-item as a template stores it and an edit sends it: its text and its own sub-items. A plain text reads as one
/// without any, which is how a request may send it and how templates stored them before sub-items could nest.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", from = "WrittenNode")]
pub struct SubItemNode {
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sub_items: Vec<SubItemNode>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum WrittenNode {
    Text(String),
    #[serde(rename_all = "camelCase")]
    Node {
        text: String,
        #[serde(default)]
        sub_items: Vec<SubItemNode>,
    },
}

impl From<WrittenNode> for SubItemNode {
    fn from(written: WrittenNode) -> SubItemNode {
        match written {
            WrittenNode::Text(text) => SubItemNode { text, sub_items: vec![] },
            WrittenNode::Node { text, sub_items } => SubItemNode { text, sub_items },
        }
    }
}

/// A sub-item of a day's to-do, with its tick.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubItemView {
    pub text: String,
    pub done: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sub_items: Vec<SubItemView>,
}

fn sub_item_list(depth: i64) -> Schema {
    let below = if depth > 1 { sub_item_list(depth - 1) } else { array(any()).max(0) };
    let text = || string().trim().min(1).max(200);
    let node = object([("text", text()), ("subItems", below.optional())]).strict();
    array(either([text().pipe(), node.pipe()])).max(MAX_SUB_ITEMS)
}

/// A to-do's sub-items, each its text or `{ text, subItems }`, nested at most MAX_SUB_DEPTH levels.
pub fn sub_items_input() -> Schema {
    sub_item_list(MAX_SUB_DEPTH)
}

/// Where a sub-item is: its index in the to-do's list, then in that sub-item's list. An index alone reads as a path.
pub fn sub_item_path() -> Schema {
    let index = || number().int().min(0).max(MAX_SUB_ITEMS - 1);
    either([index().pipe().map(|index| json!([index])), array(index()).min(1).max(MAX_SUB_DEPTH)])
}

/// Nodes as a day's sub-items, none ticked.
pub fn unticked(nodes: &[SubItemNode]) -> Vec<SubItemView> {
    nodes
        .iter()
        .map(|node| SubItemView { text: node.text.clone(), done: false, sub_items: unticked(&node.sub_items) })
        .collect()
}

pub fn all_done(views: &[SubItemView]) -> bool {
    views.iter().all(|view| view.done)
}

/// Every node ticked or unticked.
pub fn tick_all(views: &mut [SubItemView], done: bool) {
    for view in views {
        view.done = done;
        tick_all(&mut view.sub_items, done);
    }
}

/// Ticks or unticks the node at `path` with everything under it, and settles the nodes above it. False, with nothing
/// changed, when there is no node at `path`.
pub fn tick_at(views: &mut [SubItemView], path: &[usize], done: bool) -> bool {
    let Some((index, rest)) = path.split_first() else { return false };
    let Some(target) = views.get_mut(*index) else { return false };
    if rest.is_empty() {
        target.done = done;
        tick_all(&mut target.sub_items, done);
        return true;
    }
    let found = tick_at(&mut target.sub_items, rest, done);
    if found {
        target.done = all_done(&target.sub_items);
    }
    found
}

/// The new sub-items, each kept one taking the tick of an old one with the same text among its siblings (and the same
/// for its own sub-items), in order; a node with sub-items is then done exactly while all of them are.
pub fn keep_ticks(old: &[SubItemView], nodes: &[SubItemNode]) -> Vec<SubItemView> {
    let mut unused: Vec<&SubItemView> = old.iter().collect();
    nodes
        .iter()
        .map(|node| {
            let at = unused.iter().position(|item| item.text == node.text);
            let before = at.map(|at| unused.remove(at));
            let sub_items = keep_ticks(before.map_or(&[], |item| &item.sub_items), &node.sub_items);
            let done = if sub_items.is_empty() { before.is_some_and(|item| item.done) } else { all_done(&sub_items) };
            SubItemView { text: node.text.clone(), done, sub_items }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn nodes(value: Value) -> Vec<SubItemNode> {
        serde_json::from_value(value).unwrap()
    }

    fn views(value: Value) -> Vec<SubItemView> {
        serde_json::from_value(value).unwrap()
    }

    fn issues(schema: Schema, input: Value) -> Value {
        json!(schema.check(Some(&input)).unwrap_err())
    }

    #[test]
    fn plain_texts_and_nodes_read_alike() {
        let read = nodes(json!(["Emails", { "text": "Chat", "subItems": ["Slack", { "text": "X", "subItems": [] }] }]));
        assert_eq!(
            json!(read),
            json!([{ "text": "Emails" }, { "text": "Chat", "subItems": [{ "text": "Slack" }, { "text": "X" }] }])
        );
        let input = json!([" a ", { "text": "b", "subItems": ["c", { "text": "d", "subItems": [] }] }]);
        let parsed: Vec<SubItemNode> = sub_items_input().parse(Some(&input)).unwrap();
        assert_eq!(parsed, nodes(json!(["a", { "text": "b", "subItems": ["c", "d"] }])));
    }

    #[test]
    fn ticks_go_down_the_tree_and_settle_up_it() {
        let mut list = unticked(&nodes(json!([{ "text": "Shop", "subItems": ["Orders", "Stock"] }, "Site"])));
        assert!(tick_at(&mut list, &[0, 0], true) && !list[0].done);
        assert!(tick_at(&mut list, &[0, 1], true) && list[0].done && !all_done(&list));
        assert!(tick_at(&mut list, &[0], false) && !list[0].sub_items[0].done);
        let before = list.clone();
        assert!(!tick_at(&mut list, &[1, 0], true) && !tick_at(&mut list, &[2], true));
        assert_eq!(list, before);
        tick_all(&mut list, true);
        assert!(list[0].sub_items[1].done && all_done(&list));
    }

    #[test]
    fn an_edit_keeps_the_ticks_of_texts_kept_among_their_siblings() {
        let old = views(json!([
            { "text": "Shop", "done": false, "subItems": [{ "text": "Orders", "done": false }, { "text": "Stock", "done": true }] },
            { "text": "Twice", "done": true },
            { "text": "Twice", "done": false },
        ]));
        let new = nodes(json!([{ "text": "Shop", "subItems": ["Stock"] }, "Twice", "Twice", "Twice", "Orders"]));
        let kept: Vec<(String, bool)> = keep_ticks(&old, &new).into_iter().map(|item| (item.text, item.done)).collect();
        let expected = [("Shop", true), ("Twice", true), ("Twice", false), ("Twice", false), ("Orders", false)];
        assert_eq!(kept, expected.map(|(text, done)| (text.to_string(), done)));
    }

    #[test]
    fn issues_read_like_zod() {
        let not_text = json!({ "expected": "string", "code": "invalid_type", "path": [], "message": "Invalid input: expected string, received object" });
        assert_eq!(
            issues(sub_items_input(), json!([{ "text": "a", "x": 1 }])),
            json!([{ "code": "unrecognized_keys", "keys": ["x"], "path": [0], "message": "Unrecognized key: \"x\"" }])
        );
        assert_eq!(
            issues(sub_items_input(), json!([{ "text": "a", "subItems": [{ "text": "b", "subItems": ["c"] }] }])),
            json!([{ "code": "invalid_union", "path": [0], "message": "Invalid input", "errors": [[not_text], [
                { "code": "invalid_union", "path": ["subItems", 0], "message": "Invalid input", "errors": [[not_text], [
                    { "origin": "array", "code": "too_big", "maximum": 0, "inclusive": true, "path": ["subItems"], "message": "Too big: expected array to have <=0 items" },
                ]] },
            ]] }])
        );
        assert_eq!(issues(sub_items_input(), json!(vec![5; 31])).as_array().unwrap().len(), 1);
        assert_eq!(issues(sub_item_path(), json!([40]))[0]["path"], json!([0]));
        assert_eq!(issues(sub_item_path(), json!([]))[0]["code"], "too_small");
        assert_eq!(issues(sub_item_path(), json!(-1))[0]["errors"][0][0]["code"], "too_small");
        assert_eq!(sub_item_path().check(Some(&json!(3))).unwrap(), json!([3]));
    }
}
