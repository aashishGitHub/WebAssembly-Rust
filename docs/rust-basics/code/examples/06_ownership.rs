//! Section 06 — Ownership and borrowing
//! Run:  cargo run --example 06_ownership
//! Test: cargo test --example 06_ownership

// Takes ownership: the caller's String is moved in and freed when this function ends.
fn take(s: String) -> usize {
    s.len()
}

// Borrows (read-only): the caller keeps ownership.
fn borrow(s: &str) -> usize {
    s.len()
}

// Borrows mutably: may change the caller's value.
fn append_exclaim(s: &mut String) {
    s.push('!');
}

fn main() {
    // 1. Move
    let a = String::from("hi");
    let b = a; // ownership moves from `a` to `b`
    // println!("{a}"); // error[E0382]: borrow of moved value: `a`
    println!("b = {b}");

    // 2. Clone = explicit deep copy
    let c = b.clone();
    println!("b = {b}, c = {c}");

    // 3. Copy types (numbers, bool, char) are copied, not moved
    let n = 5;
    let m = n;
    println!("n = {n}, m = {m}");

    // 4. Shared borrow
    let len = borrow(&c);
    println!("len = {len}, and we still own c = {c}");

    // 5. Mutable borrow
    let mut msg = String::from("hello");
    append_exclaim(&mut msg);
    println!("{msg}");

    // 6. Many readers OR one writer
    let r1 = &msg;
    let r2 = &msg;
    println!("{r1} {r2}"); // last use of r1 and r2
    let r3 = &mut msg; // fine: no shared borrows are still in use
    r3.push('?');
    println!("{r3}");

    // 7. Moving into a function
    let consumed = take(msg);
    println!("consumed {consumed} bytes");
    // println!("{msg}"); // error[E0382]: `msg` was moved into `take`
}

#[cfg(test)]
mod solutions {
    // Exercise 1: return the first word as a borrowed slice (no allocation).
    fn first_word(s: &str) -> &str {
        for (i, byte) in s.bytes().enumerate() {
            if byte == b' ' {
                return &s[..i];
            }
        }
        s
    }

    // Exercise 2: double every number in place via a mutable borrow.
    fn double_all(values: &mut [i32]) {
        for v in values {
            *v *= 2; // `*` follows the reference to the value
        }
    }

    // Exercise 3: build a new String without taking ownership of the inputs.
    fn join_with_dash(a: &str, b: &str) -> String {
        format!("{a}-{b}")
    }

    #[test]
    fn finds_first_word() {
        let sentence = String::from("hello wasm world");
        assert_eq!(first_word(&sentence), "hello");
        assert_eq!(first_word("single"), "single");
    }

    #[test]
    fn doubles_in_place() {
        let mut numbers = vec![1, 2, 3];
        double_all(&mut numbers);
        assert_eq!(numbers, vec![2, 4, 6]);
    }

    #[test]
    fn joins_without_moving() {
        let left = String::from("rust");
        let joined = join_with_dash(&left, "go");
        assert_eq!(joined, "rust-go");
        assert_eq!(left, "rust"); // still usable: we only borrowed it
    }
}
