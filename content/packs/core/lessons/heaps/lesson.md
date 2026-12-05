# Heaps and Priority Queues

A heap is a tree-shaped container that always keeps the most important item at the top. A **min-heap** puts the smallest item at the root. A **max-heap** puts the largest item there.

It does not keep everything sorted. It only guarantees the root is the best item, and it keeps that promise cheaply. That is the trade-off: a heap gives you the current extreme in `O(1)` and updates in `O(log n)`, while a full sort gives you everything in order but costs more.

## The 20% you need

- A heap keeps the min or max at the root without fully sorting the data.
- Push and pop are `O(log n)`; peek is `O(1)`.
- A complete binary tree can be stored in an array using parent/child index arithmetic.
- A size-`k` heap finds the `k` largest or smallest values in `O(n log k)`.
- Heaps power top-`k`, `k`-way merge, scheduling, median streams, and Dijkstra.
- If you need the full sorted order, sort. A heap is for the current extreme.

## A tree stored in an array

A heap is a complete binary tree, so it fits in an array with no pointers.

```text
values: [1, 3, 5, 7, 9, 8]

index:   0  1  2  3  4  5
value:   1  3  5  7  9  8
```

```mermaid
flowchart TD
    H1["1"] --> H3["3"]
    H1 --> H5["5"]
    H3 --> H7["7"]
    H3 --> H9["9"]
    H5 --> H8["8"]
```

For a node at index `i`:

```text
left child  = 2 * i + 1
right child = 2 * i + 2
parent      = (i - 1) // 2
```

That arithmetic is why heaps are compact and fast. There are no child pointers to allocate or follow.

## Push and pop

When you push a value, put it at the end and bubble it up while it is smaller than its parent.

```mermaid
flowchart TD
    P["push 2"] --> A["[1, 3, 5, 7, 9, 8, 2]<br/>compare with parent 5 → swap"]
    A --> B["[1, 3, 2, 7, 9, 8, 5]<br/>compare with parent 1 → stop"]
```

When you pop the root, move the last item to the root and bubble it down.

```mermaid
flowchart TD
    P["pop 1<br/>move the last value 8 to the root"] --> A["[8, 3, 5, 7, 9]<br/>compare with children 3 and 5 → swap with 3"]
    A --> B["[3, 8, 5, 7, 9]<br/>compare with children 7 and 9; 8 is larger than 7 → swap with 7"]
    B --> C["[3, 7, 5, 8, 9]<br/>8 is now a leaf → stop"]
```

Each step moves one level, so push and pop are `O(log n)`. Peeking at the root is `O(1)`.

## Top k without sorting everything

Suppose you need the `k` largest values from a million numbers. Sorting costs `O(n log n)`. A size-`k` min-heap costs `O(n log k)`.

```text
keep a min-heap of size k

for each value:
    if heap has fewer than k values:
        push value
    else if value > heap.peek():
        pop the smallest
        push value
```

The heap holds the best `k` values seen so far. The smallest of those is at the root, so it is the one to replace when a larger value arrives.

This is **Kth Largest** and **Nearest Points**. For the kth largest, you can also use quickselect in average `O(n)` time, but the heap works well on streams and is easier to reason about.

## Merging sorted lists

Put the first item from each list into a min-heap, tagged with the list it came from.

```text
lists: [1, 4, 7], [2, 5, 8], [3, 6, 9]

heap heads: 1, 2, 3 -> pop 1 -> push 4
heap heads: 2, 3, 4 -> pop 2 -> push 5
heap heads: 3, 4, 5 -> pop 3 -> push 6
...
```

Every value enters and leaves once, and each heap operation is `O(log k)`. The total is `O(n log k)`.

## Scheduling and greedy choices

**Task Intervals** is a cooldown-scheduling problem, not a machine-counting problem. Count task frequencies, find the maximum frequency and how many tasks tie it, then apply the frame formula `(maximum - 1) * (cooldown + 1) + tied`. The answer is the larger of that frame and the task count; no heap is needed.

**Join Sticks** repeatedly joins the two shortest sticks. A min-heap gives the two shortest at each step, and the total cost is minimized by always combining the smallest pair.

## When not to use a heap

If you need the full sorted order, sort. If you need arbitrary lookups by key, use a hash map. If you need range queries, a balanced tree or sorted array may be better. A heap answers one question extremely well: **what is the current extreme?**

## Algorithms to learn with heaps

- **Heapify** — Build a heap from an array in `O(n)` by bubbling down from the middle. This is the preprocessing step for many heap problems.
- **Top-k selection** — Keep a size-`k` heap instead of sorting everything. Use a min-heap for the `k` largest and a max-heap for the `k` smallest.
- **K-way merge** — Put the head of each sorted list in a heap and repeatedly take the smallest. This merges `k` streams in `O(n log k)`.
- **Scheduling and greedy choices** — Use a heap when you repeatedly need the earliest deadline, cheapest option, or shortest job. **Join Sticks** is one example.
- **Median stream** — Keep a max-heap for the lower half and a min-heap for the upper half; balance their sizes after each insertion.
- **Dijkstra's shortest path** — A min-heap of `(distance, node)` pairs repeatedly extracts the closest unvisited node. This is the weighted-graph extension of BFS.
- **Best-first search** — Heaps are the engine behind algorithms that always expand the most promising candidate next.

If the problem says "smallest," "largest," "closest," "next best," or "merge sorted streams," a heap is a strong candidate.
