//! Section 14 — Smart pointers and concurrency basics
//! Run:  cargo run --example 14_concurrency
//! Test: cargo test --example 14_concurrency

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::{mpsc, Arc, Mutex};
use std::thread;

// Box<T>: put a value on the heap. Needed for recursive types (their size must be known).
#[derive(Debug)]
enum List {
    Node(i32, Box<List>),
    Nil,
}

use List::{Nil, Node};

fn sum(list: &List) -> i32 {
    match list {
        Node(value, next) => *value + sum(next),
        Nil => 0,
    }
}

fn main() {
    // Box
    let list = Node(1, Box::new(Node(2, Box::new(Node(3, Box::new(Nil))))));
    println!("list sum = {}", sum(&list));

    // Rc<T>: several owners of one value (single thread). Freed when the last owner goes.
    let shared = Rc::new(String::from("config"));
    let other_owner = Rc::clone(&shared); // cheap: bumps a counter, no deep copy
    println!("{shared} has {} owners", Rc::strong_count(&shared));
    drop(other_owner);
    println!("now {} owner", Rc::strong_count(&shared));

    // RefCell<T>: borrow rules checked at runtime, so you can mutate through `&`.
    let cell = RefCell::new(vec![1]);
    cell.borrow_mut().push(2);
    println!("cell = {:?}", cell.borrow());

    // Threads: spawn and join
    let handle = thread::spawn(|| (1..=10).sum::<i32>());
    println!("thread sum = {}", handle.join().unwrap());

    // Channels: send messages between threads (like Go channels / postMessage)
    let (tx, rx) = mpsc::channel();
    for id in 0..3 {
        let tx = tx.clone();
        thread::spawn(move || {
            tx.send(id * 10).unwrap();
        });
    }
    drop(tx); // close our sender so `rx.iter()` ends when the workers finish
    let mut received: Vec<i32> = rx.iter().collect();
    received.sort();
    println!("received = {received:?}");

    // Arc<Mutex<T>>: shared, mutable state across threads
    let counter = Arc::new(Mutex::new(0));
    let mut handles = Vec::new();
    for _ in 0..4 {
        let counter = Arc::clone(&counter);
        handles.push(thread::spawn(move || {
            for _ in 0..1000 {
                *counter.lock().unwrap() += 1;
            }
        }));
    }
    for h in handles {
        h.join().unwrap();
    }
    println!("counter = {}", *counter.lock().unwrap());
}

#[cfg(test)]
mod solutions {
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::thread;

    // Exercise 1: sum a slice on several threads. Scoped threads may borrow local data.
    fn parallel_sum(values: &[u64], workers: usize) -> u64 {
        let chunk_size = values.len().div_ceil(workers.max(1)).max(1);
        thread::scope(|s| {
            let handles: Vec<_> = values
                .chunks(chunk_size)
                .map(|chunk| s.spawn(move || chunk.iter().sum::<u64>()))
                .collect();
            handles.into_iter().map(|h| h.join().unwrap()).sum()
        })
    }

    #[test]
    fn sums_in_parallel() {
        let values: Vec<u64> = (1..=1000).collect();
        assert_eq!(parallel_sum(&values, 4), 500_500);
        assert_eq!(parallel_sum(&[], 4), 0);
    }

    // Exercise 2: two owners of one shared, mutable log.
    #[test]
    fn shares_a_log() {
        let log = Rc::new(RefCell::new(Vec::new()));
        let writer = Rc::clone(&log);
        writer.borrow_mut().push("started");
        writer.borrow_mut().push("finished");
        assert_eq!(log.borrow().len(), 2);
        assert_eq!(Rc::strong_count(&log), 2);
    }

    #[test]
    fn sums_box_list() {
        use super::List::{Nil, Node};
        let list = Node(5, Box::new(Node(6, Box::new(Nil))));
        assert_eq!(super::sum(&list), 11);
    }
}
