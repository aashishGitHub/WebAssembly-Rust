//! Section 05 — Control flow and match
//! Run:  cargo run --example 05_control_flow
//! Test: cargo test --example 05_control_flow

fn grade(score: u32) -> char {
    match score {
        90..=100 => 'A',
        80..=89 => 'B',
        70..=79 => 'C',
        _ => 'F', // `_` matches anything else; match must cover every case
    }
}

fn main() {
    let n = 7;

    // `if` is an expression, so it can produce a value (no ternary operator needed).
    let kind = if n % 2 == 0 { "even" } else { "odd" };
    println!("{n} is {kind}");

    for i in 0..3 {
        println!("for 0..3 -> {i}"); // 0, 1, 2 (end excluded)
    }
    for i in (1..=3).rev() {
        println!("countdown -> {i}"); // 3, 2, 1 (end included)
    }

    // `loop` runs forever until `break`; `break value` returns a value.
    let mut tries = 0;
    let found = loop {
        tries += 1;
        if tries * tries > 50 {
            break tries;
        }
    };
    println!("first number whose square > 50: {found}");

    let mut fuel = 3;
    while fuel > 0 {
        println!("fuel {fuel}");
        fuel -= 1;
    }

    // Labels let you break out of an outer loop.
    'outer: for row in 0..3 {
        for col in 0..3 {
            if row * col == 2 {
                println!("found row*col == 2 at ({row}, {col})");
                break 'outer;
            }
        }
    }

    let message = match n {
        0 => "zero",
        1 | 2 => "small",
        3..=9 => "medium",
        _ => "large",
    };
    println!("{n} is {message}, grade(85) = {}", grade(85));
}

#[cfg(test)]
mod solutions {
    // Exercise 1: FizzBuzz using match on a tuple.
    fn fizzbuzz(n: u32) -> String {
        match (n % 3, n % 5) {
            (0, 0) => "FizzBuzz".to_string(),
            (0, _) => "Fizz".to_string(),
            (_, 0) => "Buzz".to_string(),
            _ => n.to_string(),
        }
    }

    // Exercise 2: sum 1..=n using `loop` and `break value`.
    fn sum_to(n: u32) -> u32 {
        let mut i = 0;
        let mut total = 0;
        loop {
            if i > n {
                break total;
            }
            total += i;
            i += 1;
        }
    }

    #[test]
    fn fizzes() {
        assert_eq!(fizzbuzz(15), "FizzBuzz");
        assert_eq!(fizzbuzz(9), "Fizz");
        assert_eq!(fizzbuzz(10), "Buzz");
        assert_eq!(fizzbuzz(7), "7");
    }

    #[test]
    fn sums() {
        assert_eq!(sum_to(10), 55);
        assert_eq!(sum_to(0), 0);
    }

    #[test]
    fn grades() {
        assert_eq!(super::grade(95), 'A');
        assert_eq!(super::grade(12), 'F');
    }
}
