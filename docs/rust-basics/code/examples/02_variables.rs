//! Section 02 — Variables, mutability, shadowing
//! Run:  cargo run --example 02_variables
//! Test: cargo test --example 02_variables

const MAX_POINTS: u32 = 100_000;

fn main() {
    let x = 5;
    // x = 6; // error[E0384]: cannot assign twice to immutable variable `x`
    let mut count = 0;
    count += 1;
    println!("x = {x}, count = {count}, max = {MAX_POINTS}");

    // Shadowing: a *new* variable with the same name. It may even change type.
    let spaces = "   ";
    let spaces = spaces.len();
    println!("spaces = {spaces}");

    // A block is an expression: its last line (no semicolon) is its value.
    let y = {
        let inner = 3;
        inner * 2
    };
    println!("y = {y}");

    // Declare now, assign once later. Rust checks it is assigned before use.
    let label;
    if y > 5 {
        label = "big";
    } else {
        label = "small";
    }
    println!("label = {label}");
}

#[cfg(test)]
mod solutions {
    // Exercise 1: turn the text "42" into a number using shadowing.
    #[test]
    fn shadowing_changes_type() {
        let input = "42";
        let input: i32 = input.parse().unwrap();
        assert_eq!(input + 1, 43);
    }

    // Exercise 2: count even numbers from 0 to `limit` (inclusive) with a `mut` counter.
    fn count_evens(limit: u32) -> u32 {
        let mut count = 0;
        let mut n = 0;
        while n <= limit {
            if n % 2 == 0 {
                count += 1;
            }
            n += 1;
        }
        count
    }

    #[test]
    fn counts_evens() {
        assert_eq!(count_evens(10), 6);
        assert_eq!(count_evens(0), 1);
    }
}
