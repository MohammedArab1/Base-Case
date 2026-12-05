# Sliding Windows

A sliding window is a range that moves across a sequence. Instead of recomputing the range from scratch, you update the answer as one item enters and one leaves.

The reason this matters is that many problems ask about **contiguous** parts of a sequence: a substring, a subarray, a stretch of days. A naive solution rebuilds every possible range. A sliding window notices that neighboring ranges share almost all of their contents, so most of the work can be reused.

```text
window size 3

[1][3][-1] -3   5   3   6   7
 └──────┘

 1 [3][-1][-3]  5   3   6   7
    └──────┘
```

For a sum, the update is simple: add the new item, subtract the old item.

```text
sum of first window: 1 + 3 + (-1) = 3
next window: subtract 1, add -3 -> 3 - 1 + (-3) = -1
```

The window moved one step, and only two values changed. That is why the scan is `O(n)` instead of `O(n * k)`.

## The 20% you need

- A window is a contiguous range with a left edge and a right edge.
- Fixed windows are for problems that give you the window size.
- Variable windows expand and shrink to satisfy a condition.
- Keep the smallest state that answers the question: a sum, a count map, a match counter, or a deque.
- Update the state incrementally; if you rescan the window, you lose the advantage.
- Use a `while` to shrink when one removal may not be enough.

## Fixed windows

Use a fixed window when the problem names the size.

```text
for each right index:
    add nums[right]
    if window size > k:
        remove nums[left]
        left += 1
    if window size == k:
        record the answer
```

The order matters. Add first, then remove, then record. Otherwise the state may describe the wrong range.

A fixed window is useful for moving averages, maximum sums of length `k`, and checking whether two strings are anagrams of each other at the same length.

## Variable windows

A variable window is useful when the problem asks for the longest or shortest range that satisfies a condition.

```text
longest substring with no repeated characters

right expands:
[a b c a ...]
       ↑
       a repeats

left shrinks until the repeat is gone:
[a b c a ...]
 ↑
 b c a is valid again
```

The shape is:

```text
for each right:
    add item at right to state
    while state is invalid:
        remove item at left from state
        left += 1
    update best answer using the current window
```

The `while` is important. A single `if` only works when one removal is guaranteed to fix the state. When you are removing a duplicate count, for example, you may need to move the left edge several times before the count drops back to one.

## What state should the window hold?

Keep the smallest state that answers the question.

- Sum of values: one number.
- Number of distinct characters: a count of counts or a frequency map.
- Frequency of each needed character: a map plus a `matched` counter.
- Maximum in the window: a monotonic deque of candidate indices.

If you find yourself scanning the window to recompute the state, step back. The benefit of the window is that the state is updated incrementally. A window that rescans its contents is just a nested loop with extra bookkeeping.

## A worked example

**Longest Unique Stretch** asks for the longest substring with no repeated character.

```text
text = "abcabcbb"

right=0  window "a"        best 1
right=1  window "ab"       best 2
right=2  window "abc"      best 3
right=3  window "abca"     invalid: shrink to "bca"
right=4  window "bcab"     invalid: shrink to "cab"
right=5  window "cabc"     invalid: shrink to "abc"
right=6  window "abcb"     invalid: shrink to "cb"
right=7  window "cbb"      invalid: shrink to "b"
```

At each step, the window stores a count per character. When the new character makes a count greater than one, move the left edge until every count is at most one.

The best answer is recorded after the window becomes valid, not before. That ordering is easy to get wrong.

## Window maximum needs a deque

For **Window Max**, a counter is not enough. The largest value may leave, and you need the next largest.

```text
nums:  4  2  5  1  3      k = 3
deque of useful indices (values decrease):
[0]        value 4
[0, 1]     values 4, 2
[2]        5 evicts both smaller values
[2, 3]     values 5, 1
[2, 4]     values 5, 3; 3 evicts 1, index 2 is still in the window
```

The front is always the current maximum. This is the same monotonic idea as a stack, but items can also leave from the front when their index falls outside the window.

## The one-sentence check

Before coding, say:

> "The window is the longest/shortest range such that ______, and I can update ______ when an item enters or leaves."

If the blank is not cheap to update, the sliding window is not the right tool yet.

## Data structures to know first

- **Arrays and Strings** — You need a sequence with a left and right index, and you need to be comfortable with index ranges and loops.
- **Hash Maps and Sets** — Most character-count windows use a frequency map. If hash-map lookups still feel unfamiliar, review that lesson before this one.
- **Queues and Deques** — Not required for every window, but a monotonic deque is the clean way to solve window maximum. The queues lesson comes later in the track; you can treat the deque part as a preview.
- **Two Pointers** — A sliding window is a special kind of two-pointer scan. The difference is that both pointers move in the same direction and the range between them is the thing you care about.

If you know how to scan an array and update a count map, you have enough to start.
