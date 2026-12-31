//! Section 10 — Collections, iterators and closures
//! Run:  cargo run --example 10_collections
//! Test: cargo test --example 10_collections

use std::collections::HashMap;

fn main() {
    // Vec<T>: a growable array (like a JS array / Go slice)
    let mut nums: Vec<i32> = Vec::new();
    nums.push(3);
    nums.push(1);
    nums.push(2);
    let more = vec![10, 20, 30];
    println!("{nums:?} len = {} first = {:?}", nums.len(), nums.first());
    println!("more[1] = {}, more.get(10) = {:?}", more[1], more.get(10));
    nums.sort();

    // Iterators: lazy chains that run when you consume them (collect, sum, count...)
    let doubled: Vec<i32> = nums.iter().map(|n| n * 2).collect();
    let multiples_of_20: Vec<i32> = more.iter().copied().filter(|n| n % 20 == 0).collect();
    let total: i32 = more.iter().sum();
    let threshold = 15;
    let above = more.iter().filter(|n| **n > threshold).count();
    println!("doubled = {doubled:?}, x20 = {multiples_of_20:?}, total = {total}, above = {above}");

    // Three ways to loop over a Vec
    for n in &nums {
        print!("{n} "); // borrow each item
    }
    for n in nums.iter_mut() {
        *n += 100; // mutate each item
    }
    println!("\nafter iter_mut: {nums:?}");
    for (index, n) in nums.into_iter().enumerate() {
        print!("[{index}]={n} "); // consumes (moves) the Vec
    }
    println!();

    // HashMap<K, V>
    let text = "the cat and the hat";
    let mut counts: HashMap<&str, u32> = HashMap::new();
    for word in text.split_whitespace() {
        *counts.entry(word).or_insert(0) += 1;
    }
    println!("the = {:?}, dog = {:?}", counts.get("the"), counts.get("dog"));

    // Closures capture variables from their surroundings
    let mut calls = 0;
    let mut add_and_count = |a: i32, b: i32| {
        calls += 1;
        a + b
    };
    println!("{}", add_and_count(1, 2));
    println!("{}", add_and_count(3, 4));
    println!("calls = {calls}");
}

#[cfg(test)]
mod solutions {
    use std::collections::HashMap;

    // Exercise 1: squares of the odd numbers.
    fn squares_of_odds(values: &[i32]) -> Vec<i32> {
        values.iter().filter(|n| *n % 2 != 0).map(|n| n * n).collect()
    }

    // Exercise 2: the longest word (None for empty text).
    fn longest_word(text: &str) -> Option<&str> {
        text.split_whitespace().max_by_key(|w| w.len())
    }

    // Exercise 3: count characters, ignoring spaces.
    fn char_frequency(text: &str) -> HashMap<char, usize> {
        let mut freq = HashMap::new();
        for c in text.chars().filter(|c| !c.is_whitespace()) {
            *freq.entry(c).or_insert(0) += 1;
        }
        freq
    }

    #[test]
    fn squares_odds() {
        assert_eq!(squares_of_odds(&[1, 2, 3, 4, 5]), vec![1, 9, 25]);
    }

    #[test]
    fn finds_longest() {
        assert_eq!(longest_word("a bbb cc"), Some("bbb"));
        assert_eq!(longest_word("   "), None);
    }

    #[test]
    fn counts_chars() {
        let freq = char_frequency("a ba");
        assert_eq!(freq.get(&'a'), Some(&2));
        assert_eq!(freq.get(&'b'), Some(&1));
        assert_eq!(freq.get(&' '), None);
    }
}
