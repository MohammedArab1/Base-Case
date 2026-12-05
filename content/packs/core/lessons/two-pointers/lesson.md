# Two Pointers

A nested loop says: "try every pair." Two pointers say: "move one of two markers and rule out a whole region."

The second sentence is the important one. Two pointers are not just a coding trick; they are a way to avoid work you can prove is unnecessary. The trick only works when the data has an order or structure that makes discarding safe. Sorted arrays are the classic case, but linked lists, palindromes, and partitioning problems use the same idea in different shapes.

## The 20% you need

- Two pointers work when moving one marker lets you safely discard a group of candidates.
- Opposite-end pointers suit sorted arrays, palindromes, and pair sums.
- Same-direction pointers suit partitioning, compaction, and fast/slow scans.
- Fast and slow pointers find the middle or a cycle in a linked list with `O(1)` extra space.
- If order does not let you discard anything, a hash map may be the better tool.
- Write down the invariant before the loop: what do you know about the region you have ruled out?

## Pointers at opposite ends

```text
target = 11

[1, 2, 4, 7, 9]
 ↑           ↑
 left       right     sum = 10  -> too small, move left

[1, 2, 4, 7, 9]
    ↑        ↑
   left     right     sum = 11  -> found
```

Why is it safe to move `left` when the sum is too small? Because every pair starting at that same `left` uses a value at or to the left of `right`. Those sums are all too small or smaller. No valid pair can use this `left` with any remaining right value. The pointer can move on.

Each pointer crosses the array once, so the scan is `O(n)`. The array must be sorted for this particular argument to hold. If the data is unsorted, moving a pointer does not tell you which side to discard.

## Fast and slow

On a linked list, the "positions" are nodes rather than indices.

```mermaid
flowchart TB
    subgraph S1["start: both at a (slow moves 1, fast moves 2)"]
        direction LR
        A1["a (slow, fast)"] --> B1["b"] --> C1["c"] --> D1["d"] --> E1["e"]
    end
    subgraph S2["after one step"]
        direction LR
        A2["a"] --> B2["b (slow)"] --> C2["c (fast)"] --> D2["d"] --> E2["e"]
    end
    E1 ~~~ A2
```

When the fast pointer reaches the end, the slow pointer is at the middle. If the list has a cycle, the fast pointer eventually meets the slow pointer inside the loop. Both ideas use `O(1)` extra space and `O(n)` time.

This is the same "two markers" idea, but the data structure is a chain of nodes instead of an indexed row. You do not need index arithmetic to use two pointers.

## Three-sum

For **Triplet Sum**, sort the array first. Fix one value, then use two pointers on the remaining suffix to find two values that complete the target.

```text
sorted: [-4, -1, -1, 0, 1, 2]
          ^
        fixed

remaining: [-1, -1, 0, 1, 2]
            ↑           ↑
           left       right
```

The outer loop is `O(n)` and the inner scan is `O(n)`, so the total is `O(n²)`. That is much better than trying every triple in `O(n³)`.

Notice that sorting is part of the algorithm, not an afterthought. It creates the order that makes pointer movement meaningful. In an interview, say why you sorted before you start coding.

## When not to use it

Two pointers are not a magic wand. If the data is unsorted and order does not help, moving a pointer does not rule anything out. A hash map may be the better tool. If you need every pair, not just one satisfying pair, the output itself may be `O(n²)`, so no scan can beat that.

Fast/slow pointers also need a structure where following `next` is cheap. On an array, you can use indices, but on a hash map there is no natural "next" node to walk.

## A useful habit

Before you write the loop, finish this sentence:

> "When I move this pointer, I know that ______ can never be part of the answer."

If you cannot fill in the blank, the pointer movement is probably a guess. In an interview, say the invariant out loud. It makes the code easier to trust and easier to review.

## Data structures to know first

Two pointers are simple, but they depend on the layout of the data:

- **Arrays and Strings** — The core requirement. You need index access, a known direction, and often sorted order. If you are comfortable scanning a sequence from both ends, this lesson will feel natural.
- **Linked Lists** — Fast and slow pointers are one of the main linked-list techniques. The data structure lesson covers the node-and-pointer mechanics; this lesson covers the pattern.
- **Hash Maps and Sets** — Not required for the classic two-pointer scan, but useful when you need to remember values while scanning, or when order does not help and you need a different approach.

Later, **Sorting** and **Binary Search** build directly on the idea that order lets you discard work.
