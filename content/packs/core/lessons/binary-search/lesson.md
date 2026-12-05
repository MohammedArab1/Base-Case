# Binary Search

Binary search is a guessing game. You have a range of possibilities, and each guess eliminates half of them.

The idea is simple in a sorted array, but the same pattern also solves a much larger family of problems: finding the first value that satisfies a condition, the smallest capacity that works, or the boundary between "too small" and "good enough." What matters is not that the data is an array. What matters is that the search space is **monotonic**: once a condition becomes true, it stays true.

```text
sorted: [1, 2, 4, 7, 9, 11, 15]
target: 9

low=0, high=7, mid=3 -> value 7 is too small -> low=4
low=4, high=7, mid=5 -> value 11 is too large -> high=5
low=4, high=5, mid=4 -> value 9 -> found
```

## The 20% you need

- Binary search needs a range where one side is definitely wrong and the other may contain the answer.
- Use a half-open range `[low, high)` or a closed range `[low, high]`, and keep the same convention throughout.
- Compute the midpoint as `low + (high - low) // 2` to avoid overflow in fixed-width languages.
- The answer-space version searches possible answers, not indices, and needs a monotonic `can_finish` check.
- Write the invariant before the loop; most bugs are range-convention mistakes.

## Pick one range convention

Most bugs come from mixing conventions. Choose one and stay with it.

**Half-open** `[low, high)`:

```text
low = 0
high = n

while low < high:
    mid = low + (high - low) // 2
    if nums[mid] < target:
        low = mid + 1
    else:
        high = mid
```

This finds the first position whose value is at least the target. When the loop ends, `low` is that position. If no such position exists, `low == n`.

**Closed** `[low, high]`:

```text
while low <= high:
    mid = low + (high - low) // 2
    if nums[mid] == target:
        return mid
    if nums[mid] < target:
        low = mid + 1
    else:
        high = mid - 1
```

Both are correct. The half-open version is easier to adapt to lower-bound and upper-bound questions. The closed version is often easier to remember for a simple exact-match search.

Whichever you choose, update both ends consistently. A common bug is using `<` with a closed range, which skips the last possible position.

## Midpoint overflow

In JavaScript and Python, numbers are wide enough for ordinary array indices. In languages with 32-bit integers, `low + high` can overflow. Use:

```text
mid = low + (high - low) // 2
```

It computes the same midpoint without adding two large values. This is a small detail, but interviewers notice it because it shows you think about the language's limits.

## Rotated arrays

A rotated sorted array with distinct values looks like two sorted runs:

```text
[7, 9, 11, 15, 1, 2, 4]
 └── sorted ──┘ └sorted┘
```

At the midpoint, at least one side is sorted.

```text
if nums[low] <= nums[mid]:
    left half is sorted
else:
    right half is sorted
```

If the target lies inside the sorted half's value range, search there. Otherwise search the other half. The range still halves each step, so the cost remains `O(log n)`.

The key is to use the sorted side to decide which half can be discarded. You are not searching for the rotation itself; you are still searching for the target.

## Searching for an answer, not an index

Sometimes the array is not the thing you search. The answer is.

**Cargo Deadline** asks for the smallest ship capacity that can carry all packages within a number of days. The capacity can range from the largest single package to the total weight. For any proposed capacity, you can simulate the days in `O(n)`.

```text
low  = largest package
high = total weight

while low < high:
    mid = low + (high - low) // 2
    if can_finish(mid):
        high = mid
    else:
        low = mid + 1
```

This is binary search on the **answer space**. The check must be monotonic: if capacity `c` works, every capacity larger than `c` must also work. If the property is not monotonic, binary search will discard the answer.

## The invariant sentence

Before coding, complete this:

> "Everything before `low` is ______, and everything from `high` onward is ______."

For a standard search, the blanks are "too small" and "too large." For a lower-bound search, the blank might be "known to be less than the target." If you cannot fill them in, the loop condition is not ready yet.

## Data structures to know first

- **Arrays and Strings** — The basic version searches an indexed, sorted sequence. You need to read values by index and move two boundaries.
- **Trees and Binary Search Trees** — A BST is the tree-shaped version of the same "discard half" idea. You do not need it for this lesson, but it is a natural next step.

You should also be comfortable with **Sorting** and **Complexity and Big O**: binary search only works when order gives you a monotonic range, and its cost is logarithmic because each step halves the work.

If you can maintain two boundaries and state what is true outside them, you are ready.
