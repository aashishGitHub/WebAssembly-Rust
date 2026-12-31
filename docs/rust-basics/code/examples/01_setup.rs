//! Section 01 — Setup and Cargo
//! Run:  cargo run --example 01_setup
//! Test: cargo test --example 01_setup

fn greeting(name: &str) -> String {
    format!("Hello, {name}!")
}

fn main() {
    println!("{}", greeting("Rust"));

    let year = 2026;
    // {:?} is "debug" formatting: works for tuples, vectors, structs with #[derive(Debug)].
    println!("Debug print: {:?}", (year, "a tuple"));

    // dbg! prints file, line, expression and value to stderr, then returns the value.
    let next = dbg!(year + 1);
    println!("next year = {next}");
}

#[cfg(test)]
mod solutions {
    use super::greeting;

    // Exercise 1: return the greeting in upper case.
    fn shout(name: &str) -> String {
        greeting(name).to_uppercase()
    }

    // Exercise 2: greet with a number.
    fn greet_times(name: &str, times: u32) -> String {
        format!("{} x{times}", greeting(name))
    }

    #[test]
    fn greets_by_name() {
        assert_eq!(greeting("Go"), "Hello, Go!");
    }

    #[test]
    fn shouts() {
        assert_eq!(shout("ts"), "HELLO, TS!");
    }

    #[test]
    fn greets_with_count() {
        assert_eq!(greet_times("Rust", 3), "Hello, Rust! x3");
    }
}
