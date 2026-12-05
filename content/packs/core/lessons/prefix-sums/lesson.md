# Prefix Sums and Prefix Products

A prefix sum is a running total stored before you need it.

That sounds almost too simple, but it removes a lot of repeated work. If you expect many range-sum questions over the same array, precomputing the totals once turns each query into a single subtraction. This is the same instinct as keeping a running balance in a bank account instead of re-adding every transaction.

```text
numbers:      3   1   4   1   5
prefix:    0   3   4   8   9  14
           ↑
        empty prefix
```

`prefix[i]` is the sum of the first `i` numbers. The extra leading zero is not a mistake. It represents the empty prefix and removes special cases.

## The 20% you need

- `prefix[i]` is the sum of the first `i` items.
- The sum of `[left, right)` is `prefix[right] - prefix[left]`.
- Building the prefix array costs `O(n)`, but each range query becomes `O(1)`.
- A frequency map of earlier prefix sums counts subarrays that hit a target in one pass.
- The same left/right pass idea appears in prefix products and trapped-water problems.
- Write the invariant down first; most prefix-sum bugs are off-by-one errors.

## Range sums in one subtraction

The sum from index `left` to index `right`, inclusive, is:

```text
prefix[right + 1] - prefix[left]
```

```text
numbers:      3   1   4   1   5
indices:      0   1   2   3   4

sum(1..3) = prefix[4] - prefix[1]
          = 9 - 3
          = 6

check: 1 + 4 + 1 = 6
```

Building the prefix array takes `O(n)`. Each range query then takes `O(1)`. If there are many queries, that preprocessing pays for itself quickly.

The leading zero is what makes `sum(0..3) = prefix[4] - prefix[0]` work without a special case. It represents "the sum of nothing," which is zero.

## Counting subarrays

**Target Totals** asks how many contiguous subarrays sum to a target. Combine prefix sums with a frequency map.

```text
numbers:  [1, 2, 3, -1, 1], target = 3

prefix 0 -> seen {0: 1}
prefix 1 -> need -2 -> not seen
prefix 3 -> need 0  -> seen once -> count 1
prefix 6 -> need 3  -> seen once -> count 2
prefix 5 -> need 2  -> not seen
prefix 6 -> need 3  -> seen once -> count 3
```

Why does this work? If the prefix sum at position `j` minus the prefix sum at position `i` equals the target, then the items between `i` and `j` sum to the target. The map tells you how many earlier prefixes would make that true.

The map stores **frequencies**, not just presence, because different starting positions can produce the same prefix sum. If you store only a boolean, you will undercount.

This pattern works for positive, negative, and zero values, which is why it is more general than a sliding window. A sliding window usually needs a monotonic property; prefix sums do not.

## Prefix products without division

**Product Except** asks for the product of every value except the current one. Dividing the total product is tempting, but a zero breaks it.

Instead, make two passes:

```text
values:        1   2   3   4

left products: 1   1   2   6
right products:24  12   4   1

answer:        24  12   8   6
```

The left pass stores the product of everything before each index. The right pass multiplies in the product of everything after it. Each index gets both sides without division.

The same pass idea can answer "what is the tallest wall to my left and to my right?" in **Trapped Water**.

## The invariant to remember

For a prefix array with a leading zero:

> `prefix[i]` is the total of the first `i` items, and the range `[left, right)` is `prefix[right] - prefix[left]`.

If you write that sentence down first, the off-by-one errors mostly disappear.

## Data structures to know first

- **Arrays and Strings** — You need to build an array of running totals and index it carefully.
- **Hash Maps and Sets** — The subarray-counting version stores prefix sums in a frequency map. If map lookups and counts are still fuzzy, review hash maps first.
- **Matrix Traversal** — The same idea becomes a 2D prefix sum when you need to sum a rectangle inside a grid. You do not need it for this lesson, but it is a natural extension.

If you can build a running total and subtract two positions, you are ready.
