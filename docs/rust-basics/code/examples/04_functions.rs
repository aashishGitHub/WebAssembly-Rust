//! Section 04 — Functions and expressions
//! Run:  cargo run --example 04_functions
//! Test: cargo test --example 04_functions

// Parameter types and the return type are always written out.
fn add(a: i32, b: i32) -> i32 {
    a + b // no semicolon: this expression is the return value
}

// `&'static str` = a string literal baked into the program (lifetimes: section 12).
fn describe(n: i32) -> &'static str {
    if n < 0 {
        return "negative"; // early return uses `return`
    }
    if n == 0 {
        "zero"
    } else {
        "positive"
    }
}

// Return several values with a tuple.
fn min_max(values: &[i32]) -> (i32, i32) {
    let mut min = values[0];
    let mut max = values[0];
    for &v in values {
        if v < min {
            min = v;
        }
        if v > max {
            max = v;
        }
    }
    (min, max)
}

// A function that returns nothing returns `()` ("unit"), like `void`.
fn log(message: &str) {
    println!("[log] {message}");
}

fn main() {
    println!("2 + 3 = {}", add(2, 3));
    println!("-4 is {}", describe(-4));
    let (lo, hi) = min_max(&[4, -1, 9, 3]);
    println!("min = {lo}, max = {hi}");
    log("done");

    // Closures are anonymous functions (more in section 10).
    let square = |x: i32| x * x;
    println!("square(7) = {}", square(7));
}

#[cfg(test)]
mod solutions {
    // Exercise 1
    fn is_even(n: i32) -> bool {
        n % 2 == 0
    }

    // Exercise 2
    fn celsius_to_fahrenheit(c: f64) -> f64 {
        c * 9.0 / 5.0 + 32.0
    }

    // Exercise 3: return (quotient, remainder)
    fn div_rem(a: i32, b: i32) -> (i32, i32) {
        (a / b, a % b)
    }

    #[test]
    fn checks_even() {
        assert!(is_even(4));
        assert!(!is_even(7));
    }

    #[test]
    fn converts_temperature() {
        assert_eq!(celsius_to_fahrenheit(100.0), 212.0);
        assert_eq!(celsius_to_fahrenheit(0.0), 32.0);
    }

    #[test]
    fn divides_with_remainder() {
        assert_eq!(div_rem(17, 5), (3, 2));
    }
}
