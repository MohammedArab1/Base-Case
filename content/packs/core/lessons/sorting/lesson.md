# Sorting

Sorting is the act of putting items in a predictable order. It is often the first step because order unlocks cheaper tools: binary search, two pointers, and simple merging.

This lesson is less about memorizing five sorting algorithms and more about knowing when order is the useful thing to buy. In an interview, the built-in sort is usually good enough. The important questions are what you sort by, what property the order gives you, and whether the `O(n log n)` cost is worth it.

## The 20% you need

- Sorting usually costs `O(n log n)` and uses `O(1)` to `O(n)` extra space depending on the algorithm.
- Sort when order lets you use binary search, two pointers, or adjacent-duplicate checks.
- Merge sort splits, sorts, and merges; it is stable and predictable.
- Quick sort partitions around a pivot; average `O(n log n)`, worst `O(n²)` with bad pivots.
- Counting sort is linear when the value range is small.
- A comparator must be consistent; sort by start or end depending on the question.

## Merge sort: split, sort, combine

Merge sort uses three ideas:

1. Split the list in half.
2. Sort each half.
3. Merge the two sorted halves.

```mermaid
flowchart TD
    Root["[5, 2, 8, 1]"]
    L["[5, 2]"]
    R["[8, 1]"]
    LS["[2, 5]"]
    RS["[1, 8]"]
    M["[1, 2, 5, 8]"]

    Root -->|split| L
    Root -->|split| R
    L -->|sort| LS
    R -->|sort| RS
    LS -->|merge| M
    RS -->|merge| M
```

The merge step is like zipping two sorted queues:

```text
left:  2, 5
right: 1, 8

compare 2 and 1 -> take 1
compare 2 and 8 -> take 2
compare 5 and 8 -> take 5
left empty      -> take 8
```

Each level of splitting touches every item once, and there are about `log n` levels. The total is `O(n log n)`. Merge sort is **stable**: items with equal keys keep their original relative order. That matters when you sort by one field and want ties to preserve an earlier order.

## Quick sort: choose a pivot, partition

Quick sort picks a pivot and moves smaller items to one side and larger items to the other.

```text
pivot = 4

[7, 2, 4, 1, 9, 3]
           ↓
[2, 1, 3]   4   [7, 9]
```

Then it sorts the two sides. With a good pivot, each side is about half the input, giving `O(n log n)` average time. With the smallest or largest value as a pivot on already-sorted data, the split is extremely uneven and the time becomes `O(n²)`.

In most languages, the built-in sort is already good. Use it unless the problem is about implementing the algorithm or needs a special property. What matters is that you can explain the trade-off between the guaranteed `O(n log n)` of merge sort and the faster average case of quick sort.

## Counting sort: when the range is small

If the values are exam scores from 0 to 100, sorting comparisons is overkill. Count how many times each value appears, then write them out in order.

```text
values: 3, 1, 3, 2

counts: index 1 -> 1
        index 2 -> 1
        index 3 -> 2

output: 1, 2, 3, 3
```

This is `O(n + k)` time and `O(k)` space, where `k` is the number of possible values. **Color Sort** is a counting problem with only three categories, so it can be solved in one pass with three write positions.

Counting sort is a good reminder that "sorting" does not always mean comparing pairs. When the value range is small and known, counting can be simpler and faster.

## Custom comparators

Many problems are "sort, then scan." The comparator encodes the insight.

```text
intervals sorted by start:
[1, 4], [2, 3], [6, 8]

intervals sorted by end:
[2, 3], [1, 4], [6, 8]
```

- Merging overlapping intervals: sort by start.
- Scheduling the most non-overlapping meetings: sort by end.
- Grouping anagrams: sort the characters of each word and use the result as a key.
- Merging `k` sorted lists: use a heap instead of sorting all values.

Keep comparators simple. A comparator must be consistent: if `a < b` and `b < c`, then `a < c`. A comparator that changes its mind can produce unpredictable results.

## What sorting buys you

After sorting, equal or nearby values are adjacent. That makes duplicates easy to find, binary search possible, and two pointers safe. The cost is usually `O(n log n)` time and, depending on the algorithm, `O(n)` extra space.

If you sort, say so. Then update your complexity and explain what the order lets you do. "I sort by start so overlapping intervals become adjacent" is a complete thought. "I sort because it is usually helpful" is not.

## Data structures to know first

- **Arrays and Strings** — Sorting operates on a sequence, and most interview sorting is done on arrays. You need index access and the ability to compare values.
- **Linked Lists** — Merge sort works naturally on linked lists because merging only changes pointers. The linked-list lesson is not required for this one, but it shows the same merge idea in a different layout.
- **Heaps** — A heap is not a sorting algorithm by itself, but it is the tool behind priority queues and `k`-way merge. When sorting everything is wasteful, a heap can keep only the best few items.

You should also be comfortable with **Complexity and Big O**, since sorting is usually the first `O(n log n)` step in a solution.

If you understand how to compare and move items in an array, you can start with this lesson. The rest is about choosing the right order.
