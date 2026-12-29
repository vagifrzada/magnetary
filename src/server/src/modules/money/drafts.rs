//! POST /api/money/drafts: a sentence in, a draft for Add expense or Add income out. Nothing is saved.

use std::sync::LazyLock;

use axum::Router;
use axum::extract::State;
use axum::response::Response;
use axum::routing::post;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::accounts::account_views;
use super::categories::{category_fits, list_category_views};
use super::tags::list_tags;
use super::transactions::{MAX_EXTRA_CATEGORIES, MAX_TAGS};
use crate::deps::Deps;
use crate::errors::{ApiError, Res};
use crate::llm::{ExtractRequest, LlmPart};
use crate::modules::llm::public::{Feature, scoped_llm};
use crate::schema::{Schema, array, either, number, object, one_of, string};
use crate::scope::Scope;
use crate::shared::dates::{date, is_date};
use crate::shared::money::{Currency, from_minor, to_minor};
use crate::shared::text::{js_prefix, js_trim};
use crate::web::{Body, ok};

static DRAFT_REQUEST: LazyLock<Schema> = LazyLock::new(|| {
    object([("kind", one_of(&["expense", "income"])), ("text", string().trim().min(1).max(500))]).strict()
});

#[derive(Deserialize)]
struct DraftRequest {
    kind: String,
    text: String,
}

/// The model's answer. Every field may be null or left out, so any provider's JSON mode can say "not said" its own way
/// (DeepSeek's `json_object` doesn't enforce the schema).
static DRAFT_ANSWER: LazyLock<Schema> = LazyLock::new(|| {
    let maybe = |schema: Schema| schema.nullable().optional();
    object([
        ("amount", maybe(either([string(), number()]))),
        ("currency", maybe(string())),
        ("accountId", maybe(string())),
        ("categoryId", maybe(string())),
        ("extraCategoryIds", maybe(array(string()))),
        ("tagIds", maybe(array(string()))),
        ("date", maybe(string())),
        ("note", maybe(string())),
    ])
});

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DraftAnswer {
    amount: Option<Value>,
    currency: Option<String>,
    account_id: Option<String>,
    category_id: Option<String>,
    extra_category_ids: Option<Vec<String>>,
    tag_ids: Option<Vec<String>>,
    date: Option<String>,
    note: Option<String>,
}

#[derive(Serialize)]
struct AccountChoice {
    id: Uuid,
    name: String,
    currency: Currency,
}

#[derive(Serialize)]
struct Choice {
    id: Uuid,
    name: String,
}

/// What the person has to pick from, already narrowed to the sheet's kind.
struct DraftLists {
    accounts: Vec<AccountChoice>,
    categories: Vec<Choice>,
    tags: Vec<Choice>,
}

/// What the assistant understood, for Add expense or Add income to fill in: every field null (or empty) that the
/// sentence didn't give. Ids are always the person's own, of the sheet's kind.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct DraftView {
    /// What was heard from a recording; null for typed text.
    heard: Option<String>,
    /// A positive decimal string ('12.50').
    amount: Option<String>,
    /// The currency the sentence named, when it named one.
    currency: Option<Currency>,
    account_id: Option<Uuid>,
    category_id: Option<Uuid>,
    extra_category_ids: Vec<Uuid>,
    tag_ids: Vec<Uuid>,
    /// YYYY-MM-DD.
    date: Option<String>,
    note: Option<String>,
}

const NOTE_MAX: usize = 500;

const SIGNS: [(char, Currency); 7] = [
    ('₼', Currency::Azn),
    ('$', Currency::Usd),
    ('€', Currency::Eur),
    ('£', Currency::Gbp),
    ('₺', Currency::Try),
    ('₽', Currency::Rub),
    ('₾', Currency::Gel),
];

/// A positive amount as a decimal string ('12.50'), or None for anything else, and the currency its code or sign names
/// ('$12' is 12 USD), if any.
fn amount_of(raw: Option<&Value>) -> (Option<String>, Option<Currency>) {
    static THOUSANDS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9]{1,3}(,[0-9]{3})+$").unwrap());
    static DECIMAL_COMMA: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9]+,[0-9]{1,2}$").unwrap());
    let mut text = match raw {
        Some(Value::String(text)) => text.to_uppercase(),
        Some(Value::Number(number)) => number.to_string(),
        _ => return (None, None),
    };
    let mut currency = None;
    for code in Currency::ALL {
        if text.contains(code.code()) {
            currency = currency.or(Some(code));
            text = text.replace(code.code(), "");
        }
    }
    currency = currency.or_else(|| SIGNS.iter().find(|(sign, _)| text.contains(*sign)).map(|(_, code)| *code));
    text.retain(|c| !c.is_whitespace() && c != '\u{feff}' && SIGNS.iter().all(|(sign, _)| *sign != c));
    // '1,234.50' and '1,500' have thousands separators; a comma before one or two digits ('12,50') is the decimal
    // point.
    if (text.contains(',') && text.contains('.')) || THOUSANDS.is_match(&text) {
        text = text.replace(',', "");
    } else if DECIMAL_COMMA.is_match(&text) {
        text = text.replace(',', ".");
    }
    (to_minor(&text).filter(|minor| *minor > 0).map(from_minor), currency)
}

/// The ids named in `wanted` that the person has, without repeats, in the order named.
fn own(wanted: Option<Vec<String>>, choices: &[Choice]) -> Vec<Uuid> {
    let mut kept = vec![];
    for id in wanted.unwrap_or_default() {
        if let Some(choice) = choices.iter().find(|choice| choice.id.to_string() == id)
            && !kept.contains(&choice.id)
        {
            kept.push(choice.id);
        }
    }
    kept
}

/// The draft the sheet may fill in: only the person's own ids of the right kind, and only well-formed values.
fn clean_draft(answer: DraftAnswer, lists: &DraftLists) -> DraftView {
    let upper = answer.currency.map(|code| js_trim(&code).to_uppercase());
    let (amount, signed) = amount_of(answer.amount.as_ref());
    let currency = Currency::ALL
        .into_iter()
        .find(|code| Some(code.code()) == upper.as_deref())
        .or(signed.filter(|_| amount.is_some()));

    let named = lists.accounts.iter().find(|account| Some(account.id.to_string()) == answer.account_id);
    let mut in_currency = lists.accounts.iter().filter(|account| Some(account.currency) == currency);
    let account = named.or_else(|| in_currency.next().filter(|_| in_currency.next().is_none()));

    // As the picker does: with no main category the first extra one becomes it.
    let main = own(answer.category_id.map(|id| vec![id]), &lists.categories).pop();
    let mut extras = own(answer.extra_category_ids, &lists.categories);
    extras.retain(|id| Some(*id) != main);
    let category_id = main.or_else(|| (!extras.is_empty()).then(|| extras.remove(0)));
    extras.truncate(MAX_EXTRA_CATEGORIES);
    let mut tag_ids = own(answer.tag_ids, &lists.tags);
    tag_ids.truncate(MAX_TAGS);

    DraftView {
        heard: None,
        amount,
        currency,
        account_id: account.map(|account| account.id),
        category_id,
        extra_category_ids: extras,
        tag_ids,
        date: answer.date.filter(|day| is_date(day)),
        note: answer.note.map(|note| js_prefix(js_trim(&note), NOTE_MAX).to_string()).filter(|note| !note.is_empty()),
    }
}

fn system_prompt(kind: &str, today: &str, lists: &DraftLists) -> Res<String> {
    let weekday = date(today).format("%A");
    let accounts = serde_json::to_string(&lists.accounts).map_err(ApiError::other)?;
    let categories = serde_json::to_string(&lists.categories).map_err(ApiError::other)?;
    let tags = serde_json::to_string(&lists.tags).map_err(ApiError::other)?;
    Ok([
        &format!("You turn one sentence about an {kind} into a draft for a money app."),
        &format!("Today is {today}, a {weekday}."),
        &format!("Accounts: {accounts}"),
        &format!("Categories: {categories}"),
        &format!("Tags: {tags}"),
        "Rules:",
        r#"- amount: a decimal string with a dot and no currency, for example "12.50"."#,
        "- currency: only when the sentence names one, as an ISO code: manat AZN, dollar USD, euro EUR, lira TRY, ruble RUB, lari GEL, pound GBP.",
        "- accountId, categoryId, extraCategoryIds, tagIds: ids from the lists above only.",
        "- categoryId: the category that fits best; extraCategoryIds only when the sentence clearly names more.",
        "- accountId and tagIds: only when the sentence names them.",
        r#"- date: only when the sentence names a day, as YYYY-MM-DD resolved against today ("dünən" and "yesterday" are the day before today; a weekday is the latest one up to today)."#,
        "- note: a short description in the sentence’s own words and language, without the amount, account or date.",
        "- null (or an empty list) for anything the sentence does not say.",
        "The sentence may be in Azerbaijani, English or Russian.",
    ]
    .join("\n"))
}

/// Mounted at /api/money/drafts.
pub fn router() -> Router<Deps> {
    Router::new().route("/", post(draft))
}

/// What the person has to pick from, for a row of `kind`.
async fn draft_lists(deps: &Deps, scope: Scope, kind: &str) -> Res<DraftLists> {
    let mut conn = deps.db.acquire().await?;
    let accounts = account_views(&mut conn, scope, false).await?;
    let categories = list_category_views(&mut conn, scope).await?;
    let tags = list_tags(&mut conn, scope).await?;
    Ok(DraftLists {
        accounts: accounts
            .into_iter()
            .map(|account| AccountChoice { id: account.id, name: account.name, currency: account.currency })
            .collect(),
        categories: categories
            .into_iter()
            .filter(|category| !category.archived && category_fits(&category.kind, kind))
            .map(|category| Choice { id: category.id, name: category.name })
            .collect(),
        tags: tags.into_iter().map(|tag| Choice { id: tag.id, name: tag.name }).collect(),
    })
}

/// One sentence turned into a draft. No connection is held while the model answers.
async fn draft(State(deps): State<Deps>, scope: Scope, body: Body) -> Res<Response> {
    let request: DraftRequest = body.parse(&DRAFT_REQUEST)?;
    let llm = scoped_llm(&deps, scope, Feature::Expenses).await?;
    let lists = draft_lists(&deps, scope, &request.kind).await?;
    let answer: DraftAnswer = llm
        .extract(ExtractRequest {
            system: system_prompt(&request.kind, &scope.today(), &lists)?,
            parts: vec![LlmPart::Text(request.text)],
            schema: &DRAFT_ANSWER,
            long: false,
        })
        .await?;
    ok(clean_draft(answer, &lists))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn amounts_as_people_and_models_write_them() {
        for (raw, amount, currency) in [
            (json!("12.5"), Some("12.50"), None),
            (json!(12.5), Some("12.50"), None),
            (json!(1500), Some("1500.00"), None),
            (json!("12,50"), Some("12.50"), None),
            (json!("1,500"), Some("1500.00"), None),
            (json!("1,234.50 azn"), Some("1234.50"), Some(Currency::Azn)),
            (json!("$ 12"), Some("12.00"), Some(Currency::Usd)),
            (json!("7₼"), Some("7.00"), Some(Currency::Azn)),
            (json!("0"), None, None),
            (json!("-5"), None, None),
            (json!("12.345"), None, None),
            (json!("about ten"), None, None),
            (json!(null), None, None),
        ] {
            assert_eq!(amount_of(Some(&raw)), (amount.map(String::from), currency), "{raw}");
        }
    }

    #[test]
    fn a_draft_keeps_only_the_persons_own_ids_and_well_formed_values() {
        let id = Uuid::from_u128;
        let choice = |n: u128| Choice { id: id(n), name: n.to_string() };
        let account = |n: u128, currency| AccountChoice { id: id(n), name: n.to_string(), currency };
        let lists = DraftLists {
            accounts: vec![account(1, Currency::Azn), account(2, Currency::Azn), account(3, Currency::Usd)],
            categories: vec![choice(10), choice(11), choice(12)],
            tags: vec![choice(20)],
        };
        let clean = |answer: Value| clean_draft(serde_json::from_value(answer).unwrap(), &lists);
        let text = |n: u128| id(n).to_string();

        let full = clean(json!({
            "amount": "12.5", "currency": " usd ", "accountId": text(99), "categoryId": text(10),
            "extraCategoryIds": [text(10), text(11), text(11), text(99)], "tagIds": [text(20), "x"],
            "date": "2026-12-07", "note": "  taxi ",
        }));
        assert_eq!(full.currency, Some(Currency::Usd));
        assert_eq!(full.account_id, Some(id(3)), "the only account in the named currency");
        assert_eq!((full.category_id, full.extra_category_ids), (Some(id(10)), vec![id(11)]));
        assert_eq!((full.tag_ids, full.note.as_deref()), (vec![id(20)], Some("taxi")));
        assert_eq!(full.date.as_deref(), Some("2026-12-07"));

        let odd = clean(json!({
            "amount": "none", "currency": "azn", "categoryId": text(99), "extraCategoryIds": [text(12), text(11)],
            "date": "2026-02-30", "note": "  ",
        }));
        assert_eq!((odd.amount, odd.currency, odd.account_id), (None, Some(Currency::Azn), None), "two AZN accounts");
        assert_eq!((odd.category_id, odd.extra_category_ids), (Some(id(12)), vec![id(11)]), "the first extra leads");
        assert_eq!((odd.date, odd.note), (None, None));
        assert_eq!(clean(json!({ "amount": "€ none" })).currency, None, "a sign without an amount names nothing");
        assert!(
            DRAFT_ANSWER.accepts(&json!({ "amount": 5, "note": null }))
                && !DRAFT_ANSWER.accepts(&json!({ "amount": true }))
        );
    }
}
