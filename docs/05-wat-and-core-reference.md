# 5. WAT and WebAssembly core reference

**Level:** intermediate to senior  
**Outcome:** read the text format, understand the core types and definitions, and recognize the requested core instruction families.

## How to read the examples

WAT uses nested parentheses to show module structure and linear instruction sequences to show a function body. Values are generally consumed from and produced onto a typed operand stack; locals and globals provide named storage. The module below defines one memory and one function, and exports both names for its host to discover.

## WAT: reading a function

```wat
(module
  (memory (export "memory") 1)
  (func (export "sum_two") (param $a i32) (param $b i32) (result i32)
    local.get $a
    local.get $b
    i32.add))
```

**Q: Why is WAT useful if compilers generate Wasm?**  
**A:** It is a human-readable representation useful for learning, inspection, minimal examples, and debugging. Production source is usually Rust/C/C++/Go/etc.; WAT is not the same as LLVM's assembly output.

**Q: How do I convert WAT to binary?**  
**A:** Use a tool such as WABT: `wat2wasm sample.wat -o sample.wasm`. Convert back with `wasm2wat sample.wasm`. Then validate/run with tools targeting the features you actually use.

Read the function body in execution order: `local.get $a` pushes the first parameter, `local.get $b` pushes the second, and `i32.add` consumes those two values and pushes their sum. The `(result i32)` declaration tells the validator what value must be left when the function ends.

- [Understanding the text format](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Understanding_the_text_format)
- [Converting text format to Wasm](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Text_format_to_Wasm)

## Value types

| Type | Short answer |
| --- | --- |
| [`i32`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/i32) | 32-bit integer; commonly used for indexes, flags, and narrow integer values. |
| [`i64`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/i64) | 64-bit integer. JS API interoperability and language bindings need to account for BigInt/ABI rules. |
| [`f32`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/f32) | 32-bit floating point. |
| [`f64`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/f64) | 64-bit floating point; common for JS number APIs. |
| [`v128`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/v128) | 128-bit vector value used by SIMD operations. |
| [`funcref`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/funcref) | Function reference type, used for indirect calls/tables. |
| [`exnref`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/exnref) | Exception reference type for exception-handling instructions. |
| [`externref`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types/externref) | Opaque host reference, such as a JS value; it is not a raw pointer into linear memory. |

## Definitions

**Q: What does an import declaration mean?**  
**A:** The module requires a host-provided value/function with a matching module/name and compatible type. Imports make capabilities explicit; they are not automatically available.

Definitions form the module's interface and state layout. Function types constrain calls; memories/tables declare limits; globals hold typed values; data/element segments provide initialization; imports declare host dependencies; tags describe typed exception payloads. When debugging a linker error, compare the actual imports with the import declarations instead of guessing from source-level names.

- [Function type](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/types/func): function parameters and results.
- [`data`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/data): initialized bytes for linear memory.
- [`elem`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/elem): initialized references for a table.
- [`global`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/global): typed global value, mutable or immutable.
- [`import`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/import): external function/global/memory/table/tag requirement.
- [`memory`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/memory): declared linear-memory limits and properties.
- [`table`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/table): declared reference table and limits.
- [`tag`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions/tag): exception signature used to identify exception payload types.

## Control flow instructions

**Q: Why is Wasm control flow structured?**  
**A:** Branches target structured labels (`block`, `loop`, `if`) rather than arbitrary source addresses. This structure supports validation and compilation.

For a beginner, read a branch depth as “which enclosing structured label should execution jump to?” A `loop` label is the natural place to branch back; a `block` label is commonly used to branch out. Compilers generate these constructs from ordinary `if`, `while`, and `switch` source code.

Each link answers “what does this instruction do?” in MDN:

- [`block`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/block) opens a labeled structured region.
- [`br`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/br) branches to a label/depth.
- [`br_if`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/br_if) branches when its condition is nonzero.
- [`br_table`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/br_table) selects a branch target from an index.
- [`call`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/call) invokes a function.
- [`drop`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/drop) discards a stack value.
- [`end`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/end) closes a structured instruction/function.
- [`if...else`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/if...else) selects a structured branch.
- [`loop`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/loop) opens a loop label.
- [`nop`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/nop) has no effect.
- [`return`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/return) exits the current function.
- [`select`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/select) chooses one of two stack values.
- [`unreachable`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Control_flow/unreachable) traps if execution reaches it.

## Linear memory, data, tables, and variables

**Q: How should I reason about an address?**  
**A:** It is an offset in a module's linear memory, not a native process pointer. A source-language pointer may be represented by an integer offset, but its ABI, bounds, alignment, and lifetime are toolchain-specific. Validate `offset` and `length` together before using them in a host interface.

| Family / operation | Practical answer |
| --- | --- |
| [`data.drop`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Data/drop) | Marks a passive data segment as no longer needed. |
| [`elem.drop`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Elem/drop) | Marks a passive element segment as no longer needed. |
| [`memory.copy`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Memory/copy) | Copies bytes between memory ranges. |
| [`memory.fill`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Memory/fill) | Fills a memory range with a byte. |
| [`memory.grow`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Memory/grow) | Requests additional pages; failure is represented by the instruction's defined result. |
| [`memory.init`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Memory/init) | Copies from a data segment into memory. |
| [`memory.size`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Memory/size) | Returns current memory size in pages. |
| [`load`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Memory/load) | Loads a typed value from an address in linear memory. |
| [`store`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Memory/store) | Stores a typed value at an address in linear memory. |
| [`table.copy`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Table/copy) | Copies table references. |
| [`table.fill`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Table/fill) | Fills table slots with a reference. |
| [`table.get`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Table/get) | Reads a reference from a table index. |
| [`table.grow`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Table/grow) | Adds table slots, subject to limits. |
| [`table.init`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Table/init) | Initializes table slots from an element segment. |
| [`table.set`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Table/set) | Writes a reference to a table index. |
| [`table.size`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Table/size) | Returns the number of table elements. |
| [`global.get`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Variables/global.get) / [`global.set`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Variables/global.set) | Read a global / update a mutable global. |
| [`local`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Variables/local) | Declares a function-local value. |
| [`local.get`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Variables/local.get) / [`local.set`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Variables/local.set) | Read / write a local. |
| [`local.tee`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Variables/local.tee) | Writes a local and leaves the value on the stack. |

**Q: Why is bounds checking relevant?**  
**A:** An out-of-bounds memory access traps rather than accessing arbitrary process memory. This is a safety boundary, not a substitute for checking application-level offsets, lengths, and integer overflow.

## Numeric instructions: compact reference

**Q: Why do numeric op names have suffixes such as `_s` and `_u`?**  
**A:** For integer interpretation, `_s` means signed and `_u` unsigned; that distinction matters for comparisons, division, extension, and conversion. Check the exact operation's semantics and traps.

The links below are individual MDN instruction references; similar operations are grouped to keep review manageable.

In an interview, do not memorize the whole list. Explain the classes: arithmetic changes values, comparisons produce a condition, bitwise operations manipulate integer bits, and conversions change interpretation or width. Then call out cases where behavior matters: signed versus unsigned comparisons, division traps, floating-point NaN/rounding behavior, and truncation range.

| Topic | Instructions |
| --- | --- |
| Constants and basic arithmetic | [`const`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/const), [`add`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/add), [`sub`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/sub), [`mul`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/mul), [`div`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/div), [`rem`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/rem), [`add128`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/add128), [`sub128`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/sub128) |
| Comparisons | [`eq`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/eq), [`ne`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/ne), [`eqz`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/eqz), [`lt`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/lt), [`lt_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/lt_s), [`lt_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/lt_u), [`le`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/le), [`le_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/le_s), [`le_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/le_u), [`gt`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/gt), [`gt_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/gt_s), [`gt_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/gt_u), [`ge`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/ge), [`ge_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/ge_s), [`ge_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/ge_u) |
| Bitwise and counts | [`and`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/and), [`or`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/or), [`xor`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/xor), [`shl`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/shl), [`shr_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/shr_s), [`shr_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/shr_u), [`rotl`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/rotl), [`rotr`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/rotr), [`clz`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/clz), [`ctz`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/ctz), [`popcnt`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/popcnt) |
| Integer width and extension | [`wrap_i64`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/wrap_i64), [`extend`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/extend), [`extend8_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/extend8_s), [`extend16_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/extend16_s), [`extend32_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/extend32_s), [`mul_wide_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/mul_wide_s), [`mul_wide_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/mul_wide_u) |
| Floating-point operations | [`abs`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/abs), [`neg`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/neg), [`ceil`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/ceil), [`floor`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/floor), [`trunc`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/trunc), [`nearest`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/nearest), [`sqrt`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/sqrt), [`min`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/min), [`max`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/max), [`copysign`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/copysign) |
| Conversions and reinterpretation | [`convert`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/convert), [`trunc_f32_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/trunc_f32_s), [`trunc_f32_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/trunc_f32_u), [`trunc_f64_s`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/trunc_f64_s), [`trunc_f64_u`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/trunc_f64_u), [`demote`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/demote), [`promote_32`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/promote_32), [`reinterpret`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Numeric/reinterpret) |

## Reference instructions

Reference values are distinct from integer addresses: they represent typed references to functions or host-managed objects. This lets Wasm pass a reference without pretending it is an arbitrary byte offset in linear memory.

- [`as_non_null`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Reference/as_non_null): assert/non-null reference conversion.
- [`cast`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Reference/cast): cast a reference to a target reference type.
- [`eq`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Reference/eq): compare references for equality.
- [`func`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Reference/func): create a reference to a function.
- [`is_null`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Reference/is_null): test whether a reference is null.
- [`null`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Reference/null): produce a null reference of a chosen type.
- [`test`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Reference/test): test whether a reference has a compatible type.

## Exceptions

- [`throw`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Exception_handling/throw) raises a tagged exception with its payload.
- [`throw_ref`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Exception_handling/throw_ref) throws an exception reference.
- `try_table` and its handler clauses model structured exception handling:
  - [`try_table`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Exception_handling/try_table)
  - [`catch`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Exception_handling/try_table/catch)
  - [`catch_all`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Exception_handling/try_table/catch_all)
  - [`catch_all_ref`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Exception_handling/try_table/catch_all_ref)
  - [`catch_ref`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Exception_handling/try_table/catch_ref)

## Senior exercise

Inspect a compiler-generated WAT function that copies an input slice. Identify: (1) the imports, (2) pointer/length representation, (3) memory accesses, (4) any bounds checks, and (5) where JS/Rust strings or arrays are copied. **Answer:** derive this from the actual artifact and binding glue; there is no universal pointer ABI for every toolchain.

**Senior follow-up:** State the assumptions you found (encoding, ownership, mutability, and whether a copy occurs), then design a test that would fail if any assumption changed. This turns WAT inspection into a maintainable interface contract rather than a one-off debugging trick.
