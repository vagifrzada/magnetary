//! A signed-in browser's name, read from its user agent.

/// The first entry any of whose marks the text has. The desktop app's WebKit user agent ends in "Magnetary/<version>",
/// so it comes before Safari.
const BROWSERS: [(&str, &[&str]); 6] = [
    ("Magnetary", &["Magnetary/"]),
    ("Edge", &["Edg/", "Edge/", "EdgA/", "EdgiOS/"]),
    ("Opera", &["OPR/", "Opera"]),
    ("Firefox", &["Firefox/", "FxiOS/"]),
    ("Chrome", &["Chrome/", "CriOS/"]),
    ("Safari", &["Safari/"]),
];

/// iPhone and iPad come before macOS, whose "like Mac OS X" they also carry; Android before Linux.
const SYSTEMS: [(&str, &[&str]); 7] = [
    ("iPhone", &["iPhone"]),
    ("iPad", &["iPad"]),
    ("Android", &["Android"]),
    ("Windows", &["Windows"]),
    ("macOS", &["Macintosh", "Mac OS X"]),
    ("ChromeOS", &["CrOS"]),
    ("Linux", &["Linux"]),
];

fn first(names: &[(&'static str, &[&str])], text: &str) -> Option<&'static str> {
    names.iter().find(|(_, marks)| marks.iter().any(|mark| text.contains(mark))).map(|(name, _)| *name)
}

/// The browser and the system a user agent names, each None when it names none.
pub fn device_parts(user_agent: Option<&str>) -> (Option<&'static str>, Option<&'static str>) {
    let text = user_agent.unwrap_or("");
    (first(&BROWSERS, text), first(&SYSTEMS, text))
}

/// "Chrome on macOS", "Safari on iPhone".
pub fn device_label(user_agent: Option<&str>) -> String {
    match device_parts(user_agent) {
        (Some(browser), Some(system)) => format!("{browser} on {system}"),
        (Some(one), None) | (None, Some(one)) => one.to_string(),
        (None, None) => "Unknown device".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::device_label;

    #[test]
    fn names_browsers() {
        let mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
        for (agent, label) in [
            (format!("{mac} Chrome/131.0 Safari/537.36"), "Chrome on macOS"),
            (format!("{mac} Chrome/131.0 Safari/537.36 Edg/131.0"), "Edge on macOS"),
            (format!("{mac} Magnetary/0.1.0"), "Magnetary on macOS"),
            (
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1".into(),
                "Safari on iPhone",
            ),
            ("curl/8".into(), "Unknown device"),
        ] {
            assert_eq!(device_label(Some(&agent)), label);
        }
        assert_eq!(device_label(None), "Unknown device");
    }
}
