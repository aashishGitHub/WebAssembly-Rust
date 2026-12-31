//! Section 12 — Lifetimes (intro)
//! Run:  cargo run --example 12_lifetimes
//! Test: cargo test --example 12_lifetimes

// 'a says: the returned reference lives no longer than the shorter of `a` and `b`.
fn longest<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.len() >= b.len() {
        a
    } else {
        b
    }
}

// A struct that holds a reference must name the lifetime of that reference.
struct Excerpt<'a> {
    part: &'a str,
}

impl<'a> Excerpt<'a> {
    fn part(&self) -> &str {
        self.part
    }
}

// Lifetime elision: one input reference -> the output borrows from it. No 'a needed.
fn first_line(text: &str) -> &str {
    text.lines().next().unwrap_or("")
}

fn main() {
    let a = String::from("long string");
    let result;
    {
        let b = String::from("xyz");
        result = longest(a.as_str(), b.as_str());
        println!("longest = {result}");
    } // `b` is dropped here
    // println!("{result}"); // error[E0597]: `b` does not live long enough

    let novel = String::from("Call me Ishmael. Some years ago...");
    let first_sentence = novel.split('.').next().unwrap_or("");
    let excerpt = Excerpt {
        part: first_sentence,
    };
    println!("excerpt = {}", excerpt.part());

    println!("first line = {}", first_line("line one\nline two"));

    // 'static: lives for the whole program (string literals are stored in the binary).
    let forever: &'static str = "I live forever";
    println!("{forever}");
}

#[cfg(test)]
mod solutions {
    // Exercise 1: the longer of two slices.
    fn longer_slice<'a>(a: &'a [i32], b: &'a [i32]) -> &'a [i32] {
        if a.len() >= b.len() {
            a
        } else {
            b
        }
    }

    // Exercise 2: a word reader that hands out slices of the original text.
    struct Words<'a> {
        rest: &'a str,
    }

    impl<'a> Words<'a> {
        fn new(text: &'a str) -> Self {
            Words { rest: text }
        }

        // The returned &'a str borrows the original text, not `self`.
        fn next_word(&mut self) -> Option<&'a str> {
            let trimmed = self.rest.trim_start();
            if trimmed.is_empty() {
                return None;
            }
            let end = trimmed.find(' ').unwrap_or(trimmed.len());
            let (word, rest) = trimmed.split_at(end);
            self.rest = rest;
            Some(word)
        }
    }

    #[test]
    fn picks_longer_slice() {
        assert_eq!(longer_slice(&[1, 2], &[3]), &[1, 2]);
    }

    #[test]
    fn reads_words() {
        let text = String::from("  hello   wasm world ");
        let mut words = Words::new(&text);
        let first = words.next_word();
        let second = words.next_word(); // allowed: `first` borrows `text`, not `words`
        assert_eq!(first, Some("hello"));
        assert_eq!(second, Some("wasm"));
        assert_eq!(words.next_word(), Some("world"));
        assert_eq!(words.next_word(), None);
    }

    #[test]
    fn longest_of_two() {
        assert_eq!(super::longest("ab", "abc"), "abc");
    }
}
