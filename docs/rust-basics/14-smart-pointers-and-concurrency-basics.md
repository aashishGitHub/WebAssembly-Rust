# 14 — Smart pointers and concurrency basics

> Example: [14_concurrency.rs](code/examples/14_concurrency.rs) · Run: `cargo run --example 14_concurrency`

[← Modules](13-modules-crates-cargo.md) · [Index](README.md) · [Next: Rust to Wasm →](../02-rust-to-wasm.md)

## Why it matters

Ownership's "one owner" rule doesn't fit every situation. Recursive types, data shared by several owners, and data shared across threads all need **smart pointers**. The same ownership rules also make Rust concurrency safe: code with a data race **doesn't compile**. This is only an introduction. Web workers and Wasm threads are covered in [Q04 workers and concurrency](../questions/04-workers-and-concurrency.md).

## Key terms

- **`Box<T>`**: an owned value on the heap, needed for recursive types and `dyn Trait`.
- **`Rc<T>`**: *reference counted*. It gives several owners one value on **one thread**, and `Rc::clone` only increases a counter.
- **`RefCell<T>`**: moves the borrow rules to run time, so you can change data through a shared reference. Breaking the rules causes a panic.
- **`Arc<T>`**: an *atomic* `Rc` that is safe to share **between threads**.
- **`Mutex<T>`**: a lock that gives one thread at a time access to the data inside.
- **`thread::spawn` / `join`**: start an OS thread / wait for it to finish.
- **Channel (`mpsc`)**: send values from many producers to one consumer.
- **`move` closure**: the closure takes ownership of the variables it captures, which threads need.
- **`Send` / `Sync`**: marker traits for "safe to move to another thread" and "safe to share between threads". The compiler checks them for you. See the [glossary](glossary.md).

## Rust code

```rust
// Box: recursive type
enum List { Node(i32, Box<List>), Nil }

// Rc: shared ownership (single thread)
let shared = Rc::new(String::from("config"));
let other_owner = Rc::clone(&shared);
Rc::strong_count(&shared);          // 2

// RefCell: mutate through a shared handle (checked at run time)
let cell = RefCell::new(vec![1]);
cell.borrow_mut().push(2);

// Thread + join
let handle = thread::spawn(|| (1..=10).sum::<i32>());
handle.join().unwrap();             // 55

// Channel
let (tx, rx) = mpsc::channel();
for id in 0..3 {
    let tx = tx.clone();
    thread::spawn(move || { tx.send(id * 10).unwrap(); });
}
drop(tx);                            // close our sender so the loop below ends
let received: Vec<i32> = rx.iter().collect();

// Arc<Mutex<T>>: shared mutable state across threads
let counter = Arc::new(Mutex::new(0));
let mut handles = Vec::new();
for _ in 0..4 {
    let counter = Arc::clone(&counter);
    handles.push(thread::spawn(move || {
        for _ in 0..1000 { *counter.lock().unwrap() += 1; }
    }));
}
for h in handles { h.join().unwrap(); }
// counter is exactly 4000 — guaranteed
```

**Which pointer should you use?**

| Need | Single thread | Multiple threads |
|------|---------------|------------------|
| One owner, value on the heap | `Box<T>` | `Box<T>` |
| Several owners, read-only | `Rc<T>` | `Arc<T>` |
| Several owners, mutable | `Rc<RefCell<T>>` | `Arc<Mutex<T>>` / `Arc<RwLock<T>>` |

**async vs threads:** Rust also has `async`/`await`, but it needs a *runtime* crate such as `tokio`, or `wasm-bindgen-futures` in the browser. Threads are simpler to learn first. In Wasm, `async fn` exported with wasm-bindgen becomes a JS `Promise`.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0373 closure may outlive the current function, but it borrows x` | a thread closure borrows a local variable | `move \|\| …`, or `thread::scope` |
| ``E0277 `Rc<…>` cannot be sent between threads safely`` | you used `Rc` across threads | use `Arc` |
| `E0382 use of moved value` inside a loop that spawns threads | the same value is moved into several closures | `let x = Arc::clone(&x);` inside the loop |
| `E0072 recursive type has infinite size` | `enum List { Node(i32, List) }` | wrap it: `Box<List>` |
| `already borrowed: BorrowMutError` (panic) | two `borrow_mut()` calls on a `RefCell` at once | keep borrows short and drop them sooner |

## Compare with Go

```go
var mu sync.Mutex
counter := 0
var wg sync.WaitGroup
for i := 0; i < 4; i++ {
    wg.Add(1)
    go func() {
        defer wg.Done()
        for j := 0; j < 1000; j++ { mu.Lock(); counter++; mu.Unlock() }
    }()
}
wg.Wait()

ch := make(chan int)
go func() { ch <- 10 }()
v := <-ch
```

- `go f()` ≈ `thread::spawn`, but goroutines are much lighter than OS threads. Rust's lightweight option is `async` tasks.
- Go channels ≈ `mpsc` channels. Rust can also send *ownership* of a value through a channel.
- In Go a `sync.Mutex` sits **next to** the data, so you can forget to lock it. A Rust `Mutex<T>` **contains** the data, so you can't reach the data without locking.
- In Go a data race compiles and is only caught by `-race` at run time. In Rust it's a compile error.
- Go has no `Box`, `Rc` or `RefCell`, because the GC takes care of shared ownership.

## Compare with TypeScript

```ts
// Single-threaded event loop: no data races in normal JS
const results = await Promise.all([fetchA(), fetchB()]);   // concurrency, not parallelism

// Real parallelism = Web Workers, communicating by messages
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
worker.postMessage({ values });                              // ≈ channel send (data is copied)
worker.onmessage = (e) => console.log(e.data);               // ≈ channel receive

// Shared memory: SharedArrayBuffer + Atomics ≈ Arc + atomics/Mutex
```

- JS runs your code on **one thread**, and `async`/`await` interleaves tasks on it. Rust threads run truly in parallel.
- `postMessage` between workers ≈ an `mpsc` channel. Both pass messages instead of sharing memory.
- `SharedArrayBuffer` + `Atomics` is the only shared memory in JS, and it's what multi-threaded Wasm uses underneath.
- `Promise` ≈ Rust `Future`, but a Rust future does **nothing** until a runtime polls it, whereas a JS promise starts running right away.
- **JS note:** this repo's demos use web workers to run Wasm off the main thread. See [Q04](../questions/04-workers-and-concurrency.md).

## Exercises

1. Write `parallel_sum(values: &[u64], workers: usize) -> u64`, which splits the slice into chunks and sums them on several threads. Hint: `thread::scope` lets threads borrow local data.
2. Use `Rc<RefCell<Vec<&str>>>` to give two owners one shared log. Push to it through one owner and read the length through the other.

<details><summary>Solutions</summary>

```rust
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

let log = Rc::new(RefCell::new(Vec::new()));
let writer = Rc::clone(&log);
writer.borrow_mut().push("started");
assert_eq!(log.borrow().len(), 1);
```

Check them: `cargo test --example 14_concurrency`
</details>

## Learning takeaway

- Use `Box` for the heap and recursive types, `Rc`/`Arc` for several owners, and `RefCell`/`Mutex` to change shared data.
- `Rc` + `RefCell` is for one thread, and `Arc` + `Mutex` is for many. The compiler won't let you mix them up.
- A Rust `Mutex` *contains* its data, so a data race is a compile error rather than a runtime bug.

**You've finished the basics.** Next, compile Rust to WebAssembly: [Rust to Wasm](../02-rust-to-wasm.md), then [Q01 Rust essentials for Wasm](../questions/01-rust-essentials-for-wasm.md).
