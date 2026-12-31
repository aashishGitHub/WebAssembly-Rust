//! Section 09 — Error handling with Result
//! Run:  cargo run --example 09_errors
//! Test: cargo test --example 09_errors

use std::fmt;
use std::num::ParseIntError;

// Result<T, E> is either Ok(T) or Err(E).
fn parse_age(input: &str) -> Result<u32, ParseIntError> {
    input.trim().parse::<u32>()
}

// A custom error type is usually an enum.
#[derive(Debug, PartialEq)]
enum SignupError {
    Empty,
    NotANumber(String),
    TooYoung(u32),
}

// Display = the human-readable message (like `error.message`).
impl fmt::Display for SignupError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SignupError::Empty => write!(f, "age is empty"),
            SignupError::NotANumber(raw) => write!(f, "'{raw}' is not a number"),
            SignupError::TooYoung(age) => write!(f, "{age} is under 13"),
        }
    }
}

impl std::error::Error for SignupError {}

fn validate_age(input: &str) -> Result<u32, SignupError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(SignupError::Empty);
    }
    // `?` = "if this is Err, return it now; otherwise unwrap the Ok value".
    let age: u32 = trimmed
        .parse()
        .map_err(|_| SignupError::NotANumber(trimmed.to_string()))?;
    if age < 13 {
        return Err(SignupError::TooYoung(age));
    }
    Ok(age)
}

fn sum_ages(inputs: &[&str]) -> Result<u32, SignupError> {
    let mut total = 0;
    for input in inputs {
        total += validate_age(input)?;
    }
    Ok(total)
}

fn main() {
    match parse_age("42") {
        Ok(age) => println!("parsed {age}"),
        Err(e) => println!("failed: {e}"),
    }
    match parse_age("abc") {
        Ok(age) => println!("parsed {age}"),
        Err(e) => println!("failed: {e}"),
    }

    for input in ["30", "", "abc", "9"] {
        match validate_age(input) {
            Ok(age) => println!("{input:?} -> ok {age}"),
            Err(e) => println!("{input:?} -> error: {e}"),
        }
    }

    println!("{:?}", sum_ages(&["20", "30"]));
    println!("{:?}", sum_ages(&["20", "x"]));

    // panic! is for bugs, not expected errors. unwrap()/expect() panic on Err/None.
    let certain: u32 = "7".parse().expect("a literal 7 always parses");
    println!("certain = {certain}");
}

#[cfg(test)]
mod solutions {
    use super::{sum_ages, validate_age, SignupError};

    // Exercise 1: parse "x,y" into a tuple, using `?` and a String error.
    fn parse_point(s: &str) -> Result<(i32, i32), String> {
        let (x, y) = s.split_once(',').ok_or("missing comma")?;
        let x = x.trim().parse::<i32>().map_err(|e| e.to_string())?;
        let y = y.trim().parse::<i32>().map_err(|e| e.to_string())?;
        Ok((x, y))
    }

    #[test]
    fn parses_points() {
        assert_eq!(parse_point("3, 4"), Ok((3, 4)));
        assert_eq!(parse_point("3"), Err("missing comma".to_string()));
        assert!(parse_point("a,1").is_err());
    }

    // Exercise 2: check every SignupError variant.
    #[test]
    fn validates_ages() {
        assert_eq!(validate_age(" 20 "), Ok(20));
        assert_eq!(validate_age(""), Err(SignupError::Empty));
        assert_eq!(validate_age("x"), Err(SignupError::NotANumber("x".to_string())));
        assert_eq!(validate_age("9"), Err(SignupError::TooYoung(9)));
        assert_eq!(SignupError::TooYoung(9).to_string(), "9 is under 13");
    }

    #[test]
    fn stops_at_first_error() {
        assert_eq!(sum_ages(&["20", "30"]), Ok(50));
        assert_eq!(sum_ages(&["20", "", "x"]), Err(SignupError::Empty));
    }
}
