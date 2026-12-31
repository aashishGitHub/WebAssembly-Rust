//! Section 03 — Types, numbers and strings
//! Run:  cargo run --example 03_types
//! Test: cargo test --example 03_types

fn main() {
    // Scalar types
    let a: i32 = -7;
    let b: u8 = 255;
    let c: f64 = 3.5;
    let big: i64 = a as i64 * 1_000_000; // `as` converts between number types explicitly
    let flag: bool = true;
    let letter: char = 'R';
    println!("{a} {b} {c} {big} {flag} {letter}");

    // Overflow is handled explicitly
    println!("255 + 1 checked    = {:?}", b.checked_add(1));
    println!("255 + 1 wrapping   = {}", b.wrapping_add(1));
    println!("255 + 1 saturating = {}", b.saturating_add(1));

    // Strings: &str is a borrowed view, String is an owned, growable buffer
    let literal: &str = "hello";
    let mut owned: String = String::from(literal);
    owned.push_str(", world");
    let slice: &str = &owned[0..5];
    println!("{literal} | {owned} | {slice}");
    println!("bytes = {}, chars = {}", "héllo".len(), "héllo".chars().count());

    // Compound types
    let point: (i32, f64) = (1, 2.0);
    let (px, py) = point;
    let arr: [u8; 3] = [1, 2, 3];
    println!("{px} {py} {} {:?} len={}", point.0, arr, arr.len());
}

#[cfg(test)]
mod solutions {
    // Exercise 1: initials of an ASCII name, "Ada Lovelace" -> "AL".
    fn initials(full_name: &str) -> String {
        let mut out = String::new();
        for word in full_name.split_whitespace() {
            out.push_str(&word[0..1]);
        }
        out
    }

    // Exercise 2: add two u8 values without panicking on overflow.
    fn safe_add(a: u8, b: u8) -> Option<u8> {
        a.checked_add(b)
    }

    // Exercise 3: average of a slice of f64 (0.0 for an empty slice).
    fn average(values: &[f64]) -> f64 {
        if values.is_empty() {
            return 0.0;
        }
        let mut total = 0.0;
        for v in values {
            total += v;
        }
        total / values.len() as f64
    }

    #[test]
    fn makes_initials() {
        assert_eq!(initials("Ada Lovelace"), "AL");
        assert_eq!(initials("  grace   brewster hopper "), "gbh");
    }

    #[test]
    fn adds_safely() {
        assert_eq!(safe_add(200, 55), Some(255));
        assert_eq!(safe_add(200, 56), None);
    }

    #[test]
    fn averages() {
        assert_eq!(average(&[1.0, 2.0, 3.0]), 2.0);
        assert_eq!(average(&[]), 0.0);
    }
}
