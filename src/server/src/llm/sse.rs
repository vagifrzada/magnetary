/// Splits a stream of server-sent events into the `data:` payload of each, in order. Multi-line data is joined with
/// `\n`; comment lines and events without data are skipped.
#[derive(Default)]
pub struct SseSplitter {
    buffer: Vec<u8>,
    data: Vec<String>,
}

impl SseSplitter {
    /// The payloads completed by `chunk`, which may end anywhere, even inside a character.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.buffer.extend_from_slice(chunk);
        self.split(false)
    }

    /// The payloads left once the stream has ended.
    pub fn finish(&mut self) -> Vec<String> {
        let mut found = self.split(true);
        let rest = std::mem::take(&mut self.buffer);
        if !rest.is_empty() {
            found.extend(self.take(&rest));
        }
        found.extend(self.take(b""));
        found
    }

    fn split(&mut self, last: bool) -> Vec<String> {
        let buffer = std::mem::take(&mut self.buffer);
        let mut rest = buffer.as_slice();
        let mut found = vec![];
        while let Some(at) = rest.iter().position(|byte| matches!(byte, b'\r' | b'\n')) {
            // A `\r` at the very end may be the first half of a `\r\n` split across two chunks.
            if !last && at == rest.len() - 1 && rest[at] == b'\r' {
                break;
            }
            found.extend(self.take(&rest[..at]));
            rest = &rest[at + if rest[at..].starts_with(b"\r\n") { 2 } else { 1 }..];
        }
        self.buffer = rest.to_vec();
        found
    }

    /// Takes one line; an empty one ends the event.
    fn take(&mut self, line: &[u8]) -> Option<String> {
        if line.is_empty() {
            let data = std::mem::take(&mut self.data);
            return (!data.is_empty()).then(|| data.join("\n"));
        }
        let line = String::from_utf8_lossy(line);
        // A comment line has an empty field name.
        let (field, value) = line.split_once(':').unwrap_or((&line, ""));
        if field.trim_start_matches('\u{feff}') == "data" {
            self.data.push(value.strip_prefix(' ').unwrap_or(value).to_string());
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_same_events_wherever_the_chunks_are_cut() {
        let stream = ": hi\r\ndata: {\"a\":\"ə\"}\r\n\r\nevent: x\rdata:one\rdata:  two\r\rid: 3\n\ndata\n\ndata: last"
            .as_bytes();
        let expected = ["{\"a\":\"ə\"}", "one\n two", "", "last"];
        for size in 1..=stream.len() {
            let mut splitter = SseSplitter::default();
            let mut found: Vec<String> = stream.chunks(size).flat_map(|chunk| splitter.push(chunk)).collect();
            found.extend(splitter.finish());
            assert_eq!(found, expected, "chunks of {size}");
        }
    }
}
